import { parseArgs } from "node:util";
import type { CrewRole } from "../../context/crew-delivery";
import type { WorkflowEntry } from "../../context/overview";
import { isoTimestamp } from "../../core/schedule";
import { cloudSight } from "../../crew/cloud-sight";
import { closedWork } from "../../crew/closed-work";
import { cloudLine } from "../../crew/cloud-standing";
import { isCoordinated } from "../../crew/coordinator-turn";
import { factsOf, type CrewFacts } from "../../crew/crew-facts";
import type { CrewDeps, CrewObservation } from "../../crew/deps";
import { overseerLine } from "../../crew/overseer";
import { instructionLines, unnotedLines } from "../../crew/overseer/briefing";
import { instructionsOf } from "../../crew/overseer/instruction-store";
import { readChats } from "../../crew/overseer/read-chats";
import { whoDirects } from "../../crew/who-directs";
import { crewOn, workersOfRun, type ProjectCrews } from "../../crew/project-crews";
import { cloudKey, inTheCloud, limitsText, occupies, ofCrewInCloud, type CrewRun, type Worker } from "../../crew/rules/crews";
import { cloudLimit } from "../../crew/rules/refill";
import { freeSlots } from "../../crew/rules/slots";
import { MACHINE_WORKERS } from "../../crew/machine";
import { knownWorker } from "../../crew/worker-identity";
import { type Seen } from "../../crew/worker-observer";
import { readPlansAt } from "../../plan/read-plans";
import { stopStatus } from "../../crew/rules/cloud-run";
import { APP_NAMES, appOf } from "../../runtime/identity";
import { describeLiveness } from "../../runtime/liveness";
import { chatStartedFor, notForThisChat } from "./started-chat";
import { seenNow } from "./worker-observation";
import { SPEC_NAME } from "../../launch/title";
import { ownSessionId } from "../../sessions/own";
import { savedWork } from "./saved-work";

type Reads = CrewObservation & Pick<CrewDeps, "asyncRunner" | "liveSessions" | "chatOf" | "observeBoard">;

// `crew overseer`: the briefing for whoever runs a crew next. What it is held to, what nobody dealt with yet and how it
// stands. For whoever may take it over it also shows its work on the board. It changes nothing.

export const OVERSEER_USAGE = "crew overseer [--spec <spec>]";

export async function showCrew(root: string, args: readonly string[], crews: ProjectCrews, deps: Reads, onWorkflow?: WorkflowEntry["onWorkflow"]): Promise<string> {
  const flags = parse(args);
  if (!flags) return `usage: ${OVERSEER_USAGE}`;
  const { spec } = flags;
  const rows = crews.store.read();
  const run = crewOn(rows, crews, spec);
  const start = `crew start${spec ? ` --spec ${spec}` : ""}`;
  const own = ownSessionId(deps.env), chat = own === undefined ? undefined : await chatStartedFor(crews, own, deps);
  const stop = notForThisChat(chat, run);
  if (stop) return `Overseer: ${stop}`;
  const briefing = (role: CrewRole, ...lines: string[]) => {
    const pack = lines.join("\n"), cloud = run !== undefined && run.state !== "finished" && (ofCrewInCloud(rows, run) > 0 || cloudLimit(run) > 0);
    onWorkflow?.("oversee-crew", { crew: { role, named: spec !== undefined, cloud }, pack });
    return pack;
  };
  if (!run || run.state === "finished") return briefing("start", `Overseer: none. ${spec ? `The crew on ${spec}` : "The crew of the whole board"} ${run ? "is finished" : "was never started"}. Next: ${start}`);
  const facts = factsOf(crews, run.id, rows);
  const lines = [headLine(facts), ...await heldTo(crews, run, deps), ...questionLines(facts),
    ...workerLines(facts, await seenNow(crews, deps, workersOfRun(rows, run).filter(worker => !worker.cloud)), cloudLines(root, crews, deps))];
  const now = standing(crews, facts, deps.now().getTime());
  if (run.overseer !== undefined && run.overseer === own) return briefing("continue", ...lines, now, "Overseer: this session");
  if (chat?.kind === "next") return briefing("succeed", ...lines, now, `Overseer: ${run.overseer} started this chat to run the crew from here on. Nobody has to be asked. Next: ${start}`);
  const sessions = deps.liveSessions();
  if (!sessions.ok) return `crew overseer: can't read sessions (${sessions.reason})`;
  const work = await savedWork(root, deps, { ...(spec !== undefined && { spec }), specs: specsOf(facts) });
  const verdict = whoDirects(run.overseer, sessions.value, own), isFree = run.overseer === undefined || verdict.kind === "take-over";
  return briefing(isFree ? "succeed" : "ask", "Saved work and history are context only. No new permissions.", ...lines, ...work, ...await lastWords(run, deps), now, directedBy(run, start, verdict));
}

async function heldTo({ hub }: ProjectCrews, { id }: CrewRun, { chatOf }: Reads): Promise<string[]> {
  const rows = instructionsOf(hub, id);
  if (!rows.ok) throw Error(rows.reason);
  return [...instructionLines(rows.value, "overseer"), ...unnotedLines(await readChats(hub, id, chatOf))];
}

const LAST_WORDS = 1_000;

// An overseer that rotated says so there.
async function lastWords({ overseer }: CrewRun, { hosts }: Reads): Promise<string[]> {
  if (overseer === undefined) return [];
  const words = await hosts[appOf(overseer)].lastWords({ id: overseer, title: "" }).catch(() => undefined);
  return words ? [`Last words of session ${overseer}: ${words.slice(-LAST_WORDS)}`] : [];
}

function directedBy({ overseer }: CrewRun, start: string, verdict: ReturnType<typeof whoDirects>): string {
  if (overseer === undefined) return `Overseer: none, it was handed off. Next: ${start}`;
  return `${overseerLine(verdict)}. Next: ${verdict.kind === "take-over" ? start : `${start} --replace ${overseer}, only when the user asks for it`}`;
}

const LAST_LEFT = 10;

const headLine = ({ run, crews }: CrewFacts) =>
  `Crew on ${run.spec ?? "the whole board"} · ${run.state} · for ${run.runner} · started ${at(run.startedAt)} · ${limitsText(run, ofCrewInCloud(crews, run))}`;

// The open ones first.
const questionLines = ({ questions }: CrewFacts): string[] => [...questions].sort((a, b) => Number(a.answer !== undefined) - Number(b.answer !== undefined))
  .map(({ number, spec: on, phase, text, answer }) => `Question ${number}${on ? ` · ${[on, phase].filter(Boolean).join(" ")}` : ""} · ${text} · ${answer === undefined ? "open" : `answered: ${answer}`}`);

// A worker that ended while nobody looked still has its place in the rows.
function workerLines({ run, crews }: CrewFacts, seen: ReadonlyMap<string, Seen>, lineInCloud: (worker: Worker) => string): string[] {
  const own = workersOfRun(crews, run);
  const rows = crews.workers.filter(w => w.project === run.project);
  const closed = closedWork({ ok: true, value: rows }, []);
  const moving = own.filter(w => w.moveToCloud && (occupies(w) || closed.movesToCloud({ spec: w.spec, phase: w.target })?.worker.id === w.id));
  const isGone = ({ id }: Worker) => seen.get(id)?.liveness.kind === "ended";
  return [
    ...moving.map(w => `${w.spec} ${w.target} is scheduled to move to ${APP_NAMES[cloudKey(w.moveToCloud?.destination?.host ?? "claude")]}.`),
    ...own.filter(occupies).map((worker) => worker.cloud ? lineInCloud(worker) : workerLine(worker, seen.get(worker.id))),
    ...own.some((worker) => occupies(worker) && isGone(worker)) ? ["Those not running have ended. The next crew tick closes them and starts their phases again. To go on in the same session: crew message <id> --resume"] : [],
    ...own.filter((worker) => !occupies(worker)).slice(-LAST_LEFT).map((worker) => workerLine(worker)),
  ];
}

// Asked only for a worker that is there.
function cloudLines(root: string, { hub }: ProjectCrews, deps: Reads): (worker: Worker) => string {
  const sight = cloudSight(hub, deps.runner), now = deps.now(), plans = lazily(() => readPlansAt(root, deps, now));
  return (worker) => cloudLine(worker, deps.hosts[cloudKey(worker.host)], { sight, now: now.getTime(),
    tasks: plans().joined(worker.spec)?.phases.find(({ id }) => id === worker.target)?.tasks });
}

function lazily<T>(make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
}

function workerLine(worker: Worker, now?: Seen): string {
  const { title, state, cwd, leftAt, leftWhy, claimedAt, astray } = worker;
  const left = leftAt !== undefined && !occupies(worker) ? `${state} ${at(leftAt)}${leftWhy ? ` (${leftWhy})` : ""}` : state;
  const stop = worker.cloud?.leaves && worker.cloud.leaves.why !== "silent" && stopStatus(worker.cloud.leaves);
  const destination = (worker.closing?.declined || worker.cloud) && APP_NAMES[cloudKey(worker.host)];
  return [title, destination, knownWorker(worker).id, now?.liveness.kind === "ended" ? describeLiveness(now.liveness) : left, stop, claimedAt !== undefined && occupies(worker) && "has its claim", astray && "runs again, its place was taken", cwd].filter(Boolean).join(" · ");
}

function standing({ hub }: ProjectCrews, { run, crews }: CrewFacts, now: number): string {
  const place = crews.queue.places.findIndex(({ demand }) => demand.crew === run.id);
  const scheduling = run.state === "running" && (isCoordinated(hub, now) ? "routine scheduling is on" : "routine scheduling is off, the next crew tick starts it");
  return [`${MACHINE_WORKERS - freeSlots(crews).length} of ${MACHINE_WORKERS} slots busy`, inTheCloud(crews) > 0 && `${inTheCloud(crews)} in the cloud`, place >= 0 && `waits for a slot, place ${place + 1}`, scheduling].filter(Boolean).join(" · ");
}

function specsOf({ run, crews, questions }: CrewFacts): string[] {
  return [...new Set([...workersOfRun(crews, run).filter(occupies).map(({ spec }) => spec), ...questions.flatMap(({ spec }) => spec ?? [])])];
}

const at = (ms: number) => isoTimestamp(new Date(ms));

function parse(args: readonly string[]): { spec?: string } | undefined {
  try {
    const { spec } = parseArgs({ args: [...args], options: { spec: { type: "string" }, controller: { type: "string" } }, strict: true }).values;
    return spec !== undefined && !SPEC_NAME.test(spec) ? undefined : { ...(spec && { spec }) };
  } catch {
    return undefined;
  }
}
