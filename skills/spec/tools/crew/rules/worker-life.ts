import type { Result } from "../../core/result";
import type { Liveness } from "../../runtime/liveness";
import type { FoundStart, SendLookup } from "../../runtime/worker-host";
import { claimedBy, clashWith, fullCloud, fullCrew, nameOf, occupies, releasing, withWorker, type Closing, type Crews, type Worker, type WorkerState } from "./crews";
import { moveProblem, retryCheckout } from "./cloud-destination";
import { changedRefill } from "./refill";
import { canStillArrive, type StartFate } from "./start-fate";
import { startRefusal, strangerRefusal } from "./takeover";

// A worker's row from its slot to its end, and what may be concluded from what was seen.

const NEXT: Record<WorkerState, readonly WorkerState[]> = {
  starting: ["starting", "uncertain", "withdrawn"],
  uncertain: ["uncertain", "started", "ended", "released", "withdrawn"],
  started: ["started", "ended", "released"],
  ended: ["ended", "uncertain", "started"],
  released: ["released", "uncertain", "started"],
  withdrawn: ["withdrawn", "started"],
};

const refuse = (reason: string) => ({ ok: false, reason } as const);

// The one way a row changes after it got its place. What was seen saves whoever saw it, also after a takeover. Sending
// work needs the overseer of a running crew. A message that only a running turn takes needs the overseer.
export function changeWorker(crews: Crews, by: string, from: Worker, to: Worker): Result<Crews> {
  if (!NEXT[from.state].includes(to.state)) return refuse(`a worker that is ${from.state} can't become ${to.state}`);
  const returns = occupies(to) && !occupies(from);
  const refused = sendRefusal(crews, by, from, to)
    // A person can have its phase by now, also when the rows don't say so yet.
    ?? (returns ? releasing(crews, to) ?? claimedBy(crews, to) : undefined)
    // What it holds already is a fact. Only taking something new can clash.
    ?? (returns || to.cwd !== from.cwd ? clashWith(crews, to) : undefined);
  if (refused) return refuse(refused);
  if (from.state === "starting" && to.state === "withdrawn" && to.cloud?.filled && !to.cloud.interrupted) {
    const run = crews.runs.find(r => r.id === to.run);
    if (!run || startRefusal(run, by) || changedRefill(run, to) || fullCloud(crews, run, 0))
      to = { ...to, cloud: { ...to.cloud, superseded: true } };
  }
  return { ok: true, value: withWorker(crews, to) };
}

function sendRefusal(crews: Crews, by: string, from: Worker, to: Worker): string | undefined {
  if (from.state === "starting" && to.state === "uncertain" && to.cloud?.profile) {
    const problem = retryCheckout(crews, to)
      ?? moveProblem(crews, to, to.cloud.profile) ?? claimedBy(crews, to);
    if (problem) return problem;
  }
  if (from.cloud && to.message && !from.message) {
    if (!from.run || !occupies(from)) return "the cloud assignment is closed";
    if (to.message.stop && (!from.cloud.leaves || to.message.resume)) return "a stop cannot start work";
    if (!to.message.stop && from.cloud.waitingFor) return from.cloud.waitingFor;
    if (!to.message.stop && from.cloud.leaves) return "the cloud assignment is stopping";
  }
  if (to.run === undefined) return undefined;
  const run = crews.runs.find(({ id }) => id === to.run);
  if (to.message && !from.message && !to.message.resume) return strangerRefusal(run, by);
  if (from.message || !(to.message || (to.state === "uncertain" && from.state !== "uncertain"))) return undefined;
  return startRefusal(run, by) ?? (run && !occupies(from) ? fullCrew(crews, run, to) : undefined)
    // Its folder took a while, and "no more cloud today" can have come meanwhile.
    ?? (run && from.state === "starting" && to.cloud?.filled ? fullCloud(crews, run, 0) ?? changedRefill(run, to) : undefined);
}

export function interrupted(worker: Worker, cause: "workspace" | "sender", why: string, now: number): Worker {
  const row = withdrawn(worker, why, now);
  return worker.cloud && worker.sender && worker.state === "starting"
    ? { ...row, cloud: { ...worker.cloud, interrupted: cause } } : row;
}

export function withdrawn(worker: Worker, why: string, now: number): Worker {
  return { ...worker, state: "withdrawn", leftAt: now, leftWhy: why };
}

export function ended(worker: Worker, why: string, closing: Closing, now: number): Worker {
  return { ...told(worker), state: "ended", leftAt: now, leftWhy: why, closing };
}

// Only on the word of a person. A start on its way may still arrive.
export function givenUp(worker: Worker, seen: Liveness, closing: Closing, now: number): Result<Worker> {
  const isOnItsWay = worker.state === "starting" || (worker.state === "uncertain" && canStillArrive(worker.sentAt, now)) || (seen.kind === "unknown" && seen.starting);
  if (isOnItsWay) return refuse(`the worker on ${nameOf(worker)} is just starting. Look again in a few minutes`);
  return { ok: true, value: ended(worker, "given up, because the user said that it is over", { ...closing, givenUp: true }, now) };
}

// For everybody who names a worker that nobody can read. The folder is that of its project, for somebody in another one.
export const giveUpStep = ({ kind, spec, target, cloud }: Pick<Worker, "kind" | "spec" | "target"> & { cloud?: unknown }, folder?: string): string =>
  cloud ? `It runs in the cloud, and its crew's ticks settle it. To stop it for good, only when the user says so: crew give-up ${kind} ${spec} ${target}` :
  `Ask the user whether it is over. If it still runs, two sessions may write in one folder. Only on their yes: ${folder === undefined ? "" : `in ${folder}, `}crew give-up ${kind} ${spec} ${target}`;

function told({ message: _, ...rest }: Worker): Worker {
  return rest;
}

// A person may be slow to answer what a new terminal asks.
const TAB_OPENS_MS = 10 * 60_000;

// A tab whose session never took its phase gives its slot back.
export function afterTabOpened(tab: Worker, now: number): Worker | undefined {
  return now - tab.madeAt < TAB_OPENS_MS ? undefined : withdrawn(tab, "no session in its tab took the phase", now);
}

const NEVER_CAME = "nothing came from the cloud within 15 minutes, so that start is closed";

// What a start is, after its host was asked. Undefined: nobody can tell yet, and it keeps its place.
export function afterStart(worker: Worker, fate: StartFate, now: number): Worker | undefined {
  if (fate.kind === "confirmed") return arrived(worker, fate.start);
  // Somebody stopped it meanwhile. Closed as "never came", the crew would start its phase again.
  if (worker.cloud?.leaves) return undefined;
  return fate.kind === "never" || fate.kind === "denied" ? withdrawn(worker, worker.cloud ? NEVER_CAME : fate.reason, now) : undefined;
}

export function arrived(worker: Worker, { id, firstTurn }: FoundStart): Worker {
  // Its claim is taken for the id it has already. With another one it would belong to nobody.
  if (worker.cloud) return { ...worker, state: "started", cloud: { ...worker.cloud, ...(id && { session: id }) } };
  return { ...worker, state: "started", session: id, ...(firstTurn && { turn: firstTurn }) };
}

// What became of a message. A person can resume a worker while the message that wakes it is on its way, so that it runs says
// nothing until its host named the turn or the message can't come any more. Settled too early, the worker could end, its
// phase start anew and the message wake it beside the new one. Claude can't say that a message never arrived, so the end of
// the worker decides then.
export type MessageFate = "arrived" | "never arrived" | "ended without it";

export function fateOfMessage(worker: Worker, seen: { lookup: SendLookup["kind"]; liveness: Liveness }, now: number): MessageFate | undefined {
  if (seen.lookup === "found") return "arrived";
  const mayCome = canStillArrive(worker.sentAt, now);
  if (worker.state === "uncertain" && seen.liveness.kind === "running" && (worker.message?.accepted || !mayCome)) return "arrived";
  if (mayCome) return undefined;
  if (seen.liveness.kind === "ended") return "ended without it";
  return worker.state === "started" && seen.lookup === "absent" ? "never arrived" : undefined;
}

export function afterMessage(worker: Worker): Worker {
  const { instructions } = worker.message ?? {};
  return { ...told(worker), state: "started", ...(instructions && { knownInstructions: instructions }) };
}

// What it should have heard came back to nobody, so it is said again. Once: whoever died hears nothing the third time either.
export function afterLostMessage(worker: Worker): Worker {
  const { message, cloud, sentAt = 0 } = worker, row: Worker = { ...told(worker), state: "started" };
  if (cloud?.secondChanceAt !== undefined && cloud.secondChanceAt >= sentAt) return row;
  return message && cloud?.returned ? { ...row, cloud: { ...cloud, returned: cloud.returned.filter((each) => each.message !== message.input) } } : row;
}
