import { RETRY, retryRaces, type Tip } from "../core/land-on-ref";
import { read, type Hub } from "../hub/open";
import { storeWrite } from "../record/confirm-write";
import { confirmedIn, type RecordHistory } from "../record/confirmed";
import { ALL_OF_IT_IS_HERE } from "../sessions/dropped-changes";
import { withMarker, type Told } from "../record/event-rules";
import { kindOf } from "../record/change-kinds";
import { changeWords } from "../record/change-words";
import { nextGroup, type Group, type GroupPorts } from "../record/next-group";
import type { RecordPort } from "../record/ref";
import { giveUp, noteWaiting, unsentChanges, unsentIn, type UnsentChange } from "../record/unsent";
import type { RecordView } from "../record/view";
import { withBoardLayout } from "../record/write";
import { crewId } from "../runtime/identity";
import { noteStands } from "./note-stands";
import { whoIsTold } from "./who-is-told";

export interface SendPorts extends Omit<GroupPorts, "tooEarly"> {
  hub: Hub;
  project: string;
  record: Pick<RecordPort, "commit" | "push">;
  history(): RecordHistory;
  now(): number;
  // Brings in what an older version left in files of these clones. Answers with those that still have some, and why.
  bringOlder(commonDirs: ReadonlySet<string>): Promise<ReadonlyMap<string, string>>;
  // Reads the remote now. Answers with why it couldn't.
  refresh(): Promise<string | undefined>;
  recheck?(specs: readonly string[]): Promise<void>;
}

// `blocked`: by something on this computer, so waiting for the remote doesn't help.
export type Sent = { kind: "sent"; count: number } | { kind: "nothing" } | { kind: "problem" | "blocked"; reason: string };

// Somebody else can be faster this many times in a row.
const TRIES = 3;

// Sends what can go now in one push, one commit per change. What the hub has must be fresh: a change whose push got no
// answer is found when the hub reads the record, and only then is it safe to send it again.
export async function sendGroup(ports: SendPorts, owns = () => true): Promise<Sent> {
  return retryRaces<Sent>(TRIES, async () => {
    if (!owns()) return { kind: "nothing" };
    const waiting = unsentChanges(ports.hub, ports.project);
    if (!waiting.ok) return { kind: "problem", reason: waiting.reason };
    if (!waiting.value.length) return { kind: "nothing" };
    // Before the hub is read for sending, so what came in is part of that read.
    const stuck = await ports.bringOlder(new Set(waiting.value.map(({ commonDir }) => commonDir)));
    const problem = await ports.refresh();
    if (problem !== undefined) return { kind: "problem", reason: problem };
    return owns() ? sendOnce(ports, stuck, owns) : { kind: "nothing" };
  }, { kind: "problem", reason: "the board moved each time a change was sent" });
}

async function sendOnce(ports: SendPorts, stuck: ReadonlyMap<string, string>, owns: () => boolean): Promise<Sent | typeof RETRY> {
  const { hub, project, record, history, now } = ports;
  // One look: the push goes on top of exactly the board it was planned on.
  const seen = read(hub, (db) => ({ board: confirmedIn(db, project), unsent: unsentIn(db, project) }));
  if (!seen.ok) return { kind: "problem", reason: seen.reason };
  const { board, unsent } = seen.value;
  if (!unsent.length) return { kind: "nothing" };
  if (board.tip.kind === "absent") return { kind: "problem", reason: "the board can't be read" };
  const { sha } = board.tip;
  const bring: SendPorts["bring"] = (change, view, accepted) => {
    if (!owns()) return { kind: "offline", reason: "the sender changed" };
    if (change.command === "note") {
      const stopped = noteStands(change, { tip: sha, unsent: accepted.map((item) => item.change), history });
      if (stopped) return stopped;
    }
    return ports.bring(change, view, accepted);
  };
  const group = nextGroup(board, unsent, { ...ports, bring, tooEarly: ({ commonDir }) => stuck.get(commonDir) });
  if (!owns()) return { kind: "nothing" };
  const settled = settle(ports, group, board.tip.sha);
  if (settled !== undefined) return { kind: "problem", reason: settled };
  const silent = group.wait.find(({ behind }) => behind === "remote"), early = group.wait.find(({ behind }) => behind === "older changes" || behind === "publication");
  if (!group.send.length) return silent ? { kind: "problem", reason: silent.reason } : early ? { kind: "blocked", reason: early.reason } : { kind: "nothing" };
  const began = now();
  const tip = commitAll(record, board, group, whoIsTold(group.send, sha, history));
  if (!tip.ok) return stillQueued(ports, group, tip.reason);
  if (!owns()) return { kind: "nothing" };
  const pushed = record.push(tip.value, board.tip);
  if (pushed.kind === "refused") return RETRY;
  if (pushed.kind !== "pushed") return stillQueued(ports, group, pushed.reason, pushed.kind === "failed" ? sha : undefined);
  storeWrite(hub, project, history(), tip.value, began);
  const specs = new Set(group.send.flatMap(item => item.recheck ?? []));
  if (specs.size && owns()) await ports.recheck?.([...specs]);
  return silent ? { kind: "problem", reason: silent.reason } : { kind: "sent", count: group.send.length };
}

function stillQueued({ hub }: SendPorts, { send }: Group, reason: string, deniedAt?: string): Sent {
  const noted = noteWaiting(hub, send.map(({ change, changes }) => ({
    id: change.id, deniedAt, reason: `${changeWords(change)} remains pending (${changes.length} files). ${reason}`,
  })));
  return { kind: "problem", reason: noted.ok ? reason : noted.reason };
}

function commitAll({ commit }: SendPorts["record"], board: RecordView, { send }: Group, told: readonly Told[][]) {
  let base: Tip = board.tip;
  let last: ReturnType<RecordPort["commit"]> = { ok: false, reason: "nothing to send" };
  for (const [index, { change, changes, message }] of send.entries()) {
    last = commit(base, index === 0 ? withBoardLayout(changes, board) : changes, withMarker(message, change.marker, told[index]));
    if (!last.ok) return last;
    base = { kind: "at", sha: last.value };
  }
  return last;
}

// Writes down what doesn't go now, before anything is sent. Answers with why that failed.
function settle({ hub, project }: SendPorts, { wait, drop }: Group, tip: string): string | undefined {
  const dropped = drop.map(({ change, reason, keep: always }) => {
    const keep = always || (kindOf(change.command)?.keptWhenDropped ?? true);
    return { id: change.id, ...(reason !== undefined && { news: droppedNews(project, change, reason, keep), ...(keep && { keptBecause: reason }) }) };
  });
  const steps = [
    ...(dropped.length ? [giveUp(hub, dropped)] : []),
    noteWaiting(hub, wait.filter(({ behind }) => behind === "board"), tip),
    noteWaiting(hub, wait.filter(({ behind }) => behind !== "board" && behind !== "denied")),
  ];
  return steps.flatMap((step) => step.ok ? [] : [step.reason])[0];
}

function droppedNews(project: string, change: UnsentChange, reason: string, keep: boolean) {
  const { args, actor, facts } = change;
  const { spec, phase } = (args ?? {}) as Partial<Record<"spec" | "phase", string>>;
  return { project, kind: "change-dropped" as const, text: keep ? `${changeWords(change)} is not on the board: ${reason}. ${ALL_OF_IT_IS_HERE}` : `${changeWords(change)} was not kept: ${reason}.`,
    ...(typeof spec === "string" && { spec }), ...(typeof phase === "string" && { phase }), ...(facts && { person: facts.who }), ...(actor && { toSession: crewId(actor.ref) }) };
}
