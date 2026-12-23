import type { Tip } from "../core/land-on-ref";
import { read, type Hub } from "../hub/open";
import { storeWrite } from "../record/confirm-write";
import { confirmedIn, type RecordHistory } from "../record/confirmed";
import { withMarker } from "../record/event-rules";
import { nextGroup, type Group, type GroupPorts } from "../record/next-group";
import type { RecordPort } from "../record/ref";
import { giveUp, noteWaiting, unsentIn, type UnsentChange } from "../record/unsent";
import type { RecordView } from "../record/view";
import { withBoardLayout } from "../record/write";
import { crewId } from "../runtime/identity";

export interface SendPorts extends GroupPorts {
  hub: Hub;
  project: string;
  record: Pick<RecordPort, "commit" | "push">;
  history(): RecordHistory;
  now(): number;
  // Reads the remote now. Answers with why it couldn't.
  refresh(): Promise<string | undefined>;
}

export type Sent = { kind: "sent"; count: number } | { kind: "nothing" } | { kind: "problem"; reason: string };

// Somebody else can be faster this many times in a row.
const TRIES = 3;

// Sends what can go now in one push, one commit per change. What the hub has must be fresh: a change whose push got no
// answer is found when the hub reads the record, and only then is it safe to send it again.
export async function sendGroup(ports: SendPorts): Promise<Sent> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const problem = await ports.refresh();
    if (problem !== undefined) return { kind: "problem", reason: problem };
    const sent = sendOnce(ports);
    if (sent.kind !== "raced") return sent;
  }
  return { kind: "problem", reason: "the board moved each time a change was sent" };
}

function sendOnce(ports: SendPorts): Sent | { kind: "raced" } {
  const { hub, project, record, history, now } = ports;
  // One look: the push goes on top of exactly the board it was planned on.
  const seen = read(hub, (db) => ({ board: confirmedIn(db, project), unsent: unsentIn(db, project) }));
  if (!seen.ok) return { kind: "problem", reason: seen.reason };
  const { board, unsent } = seen.value;
  if (!unsent.length) return { kind: "nothing" };
  if (board.tip.kind === "absent") return { kind: "problem", reason: "the board can't be read" };
  const group = nextGroup(board, unsent, ports);
  const settled = settle(ports, group, board.tip.sha);
  if (settled !== undefined) return { kind: "problem", reason: settled };
  const silent = group.wait.find(({ held }) => !held);
  if (!group.send.length) return silent ? { kind: "problem", reason: silent.reason } : { kind: "nothing" };
  const began = now();
  const tip = commitAll(record, board, group);
  if (!tip.ok) return { kind: "problem", reason: tip.reason };
  const pushed = record.push(tip.value, board.tip);
  if (pushed.kind === "refused") return { kind: "raced" };
  if (pushed.kind !== "pushed") return { kind: "problem", reason: pushed.reason };
  storeWrite(hub, project, history(), tip.value, began);
  return silent ? { kind: "problem", reason: silent.reason } : { kind: "sent", count: group.send.length };
}

function commitAll({ commit }: SendPorts["record"], board: RecordView, { send }: Group) {
  let base: Tip = board.tip;
  let last: ReturnType<RecordPort["commit"]> = { ok: false, reason: "nothing to send" };
  for (const [index, { change, changes, message }] of send.entries()) {
    last = commit(base, index === 0 ? withBoardLayout(changes, board) : changes, withMarker(message, change.marker));
    if (!last.ok) return last;
    base = { kind: "at", sha: last.value };
  }
  return last;
}

// Writes down what doesn't go now, before anything is sent. Answers with why that failed.
function settle({ hub, project }: SendPorts, { wait, drop }: Group, tip: string): string | undefined {
  const dropped = drop.map(({ change, reason }) => ({ id: change.id, ...(reason !== undefined && { news: droppedNews(project, change, reason) }) }));
  const steps = [
    ...(dropped.length ? [giveUp(hub, dropped)] : []),
    noteWaiting(hub, wait.filter(({ held }) => held), tip),
    noteWaiting(hub, wait.filter(({ held }) => !held)),
  ];
  return steps.flatMap((step) => step.ok ? [] : [step.reason])[0];
}

function droppedNews(project: string, change: UnsentChange, reason: string) {
  const { command, args, actor, facts } = change;
  const { spec, phase, task } = (args ?? {}) as Partial<Record<"spec" | "phase" | "task", string>>;
  const about = [spec, task ?? (phase && `phase ${phase}`)].filter(Boolean).join(" ");
  return { project, kind: "change-dropped" as const, text: `Your ${command}${about && ` on ${about}`} was not kept: ${reason}.`,
    ...(spec && { spec }), ...(phase && { phase }), ...(facts && { person: facts.who }), ...(actor && { toSession: crewId(actor.ref) }) };
}
