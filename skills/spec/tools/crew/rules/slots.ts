import { MACHINE_WORKERS } from "../machine";
import type { Result } from "../../core/result";
import { cloudId } from "../../runtime/identity";
import { heldDestination, moveProblem, retryProblem } from "./cloud-destination";
import { changedRefill } from "./refill";
import { cloudRun, type CloudRun } from "./cloud-run";
import { claimedBy, clashWith, fullCrew, nameOf, occupies, releasing, sameWork, takesSlot, withWorker, type Crews, type Waiting, type Work, type Worker } from "./crews";
import { advanceQueue, type Line } from "./slot-queue";
import { startRefusal } from "./takeover";

// Who may start, who waits and who is next. A computer has six slots for phases, shared by all crews and by people's own
// sessions. Babysitters take none.

export interface Start extends Pick<Worker, "id" | "project" | "host" | "kind" | "spec" | "target" | "title" | "sender"> {
  run: string;
  // Who was on it last when it was chosen. Somebody since then may have finished it or asked something.
  previous: string | undefined;
  named?: true;
  retryOf?: string;
  profile?: CloudRun["profile"];
  cloud?: true | "filled";
}

export function lastOn({ workers }: Pick<Crews, "workers">, work: Work): string | undefined {
  return workers.findLast((worker) => sameWork(worker, work))?.id;
}

export type Admission =
  | { kind: "admitted"; crews: Crews; worker: Worker }
  // It keeps its place in line.
  | { kind: "waits"; crews: Crews; reason: string }
  | { kind: "refused"; reason: string };

const EVERY_SLOT = "every slot is taken or promised to a crew that asked first";

export function admit(crews: Crews, by: string, { previous, cloud, profile, named, retryOf, ...start }: Start, now: number): Admission {
  const run = crews.runs.find(({ id }) => id === start.run);
  const session = cloudId(start.id);
  const worker: Worker = { ...start, state: "starting", madeAt: now, ...(cloud && { session, cloud: { ...cloudRun(start, session, cloud === "filled")!, ...(retryOf && { retryOf }), ...(profile && { profile }) } }) };
  const prior = crews.workers.findLast(row => sameWork(row, start));
  const refused = startRefusal(run, by) ?? clashWith(crews, worker) ?? claimedBy(crews, start)
    ?? moveProblem(crews, start, profile)
    ?? (run && changedRefill(run, worker))
    ?? (!named && prior ? retryProblem(prior, worker, retryOf) : undefined)
    ?? (!named && heldDestination(crews.workers.filter(row => sameWork(row, start))) ? "waiting for a deliberate retry or return" : undefined)
    ?? (prior?.id !== previous ? `another worker was on ${nameOf(start)} since it was chosen` : undefined) ?? (run && fullCrew(crews, run, worker));
  if (refused) return { kind: "refused", reason: refused };
  if (!takesSlot(worker)) return { kind: "admitted", crews: withWorker(crews, worker), worker };
  const queue = advanceQueue(crews.queue, line(crews, now), { crew: start.run, target: start.target });
  const offered = queue.places.some(({ demand, offeredUntil }) => demand.crew === start.run && offeredUntil !== undefined);
  const slot = freeSlots(crews)[0];
  if (!offered || slot === undefined) return { kind: "waits", crews: { ...crews, queue }, reason: EVERY_SLOT };
  const placed = { ...worker, slot };
  const rest = { ...queue, places: queue.places.filter(({ demand }) => demand.crew !== start.run) };
  return { kind: "admitted", crews: withWorker({ ...crews, queue: rest }, placed), worker: placed };
}

type NewSession = Omit<Worker, "state" | "slot" | "run" | "madeAt">;

// An ordinary session that takes a phase itself. It is running already and stands in no line.
export function enroll(crews: Crews, session: NewSession, now: number): Admission {
  return inFreeSlot(crews, { ...session, state: "started", madeAt: now }, now);
}

// A tab gets its row before its terminal opens. It becomes the row of the session that opens in it.
// Asked again for a tab nobody has used, because it was closed or its launch died: that place is still the same one.
export function openTab(crews: Crews, tab: Omit<NewSession, "session">, now: number): Admission {
  const unused = crews.workers.find((worker) => worker.state === "starting" && worker.run === undefined && sameWork(worker, tab));
  if (unused) {
    const again: Worker = { ...unused, madeAt: now };
    return { kind: "admitted", crews: withWorker(crews, again), worker: again };
  }
  return inFreeSlot(crews, { ...tab, state: "starting", madeAt: now }, now);
}

// Asks as if this phase had no claim, once somebody made sure that it may be taken. The claims themselves stay.
export function withoutClaim(crews: Crews, { spec, target }: Pick<Work, "spec" | "target">, ask: (crews: Crews) => Admission): Admission {
  const admission = ask({ ...crews, claims: crews.claims.filter((claim) => claim.spec !== spec || claim.phase !== target) });
  return admission.kind === "admitted" ? { ...admission, crews: { ...admission.crews, claims: crews.claims } } : admission;
}

function inFreeSlot(crews: Crews, worker: Worker, now: number): Admission {
  const clash = clashWith(crews, worker) ?? claimedBy(crews, worker);
  const slot = unpromisedSlot(crews, now);
  if (clash || slot === undefined) return { kind: "refused", reason: clash ?? EVERY_SLOT };
  const placed = { ...worker, slot };
  return { kind: "admitted", crews: withWorker(crews, placed), worker: placed };
}

// A worker that left takes its slot, its target and its folder again before anybody writes to it. This is its row while
// the message is on its way.
export function wokenUp(crews: Crews, left: Worker, now: number): Result<Worker> {
  if (left.closing?.takenOver) return { ok: false, reason: `the user gave ${nameOf(left)} to another session. Start a new worker instead` };
  if (left.cloud) return { ok: false, reason: `the worker on ${nameOf(left)} in the cloud is closed for good. Start a new one instead` };
  if (left.kind === "babysit") return { ok: true, value: { ...inPlaceAgain(left), state: "uncertain" } };
  const slot = unpromisedSlot(crews, now);
  return slot === undefined ? { ok: false, reason: EVERY_SLOT } : { ok: true, value: { ...inPlaceAgain(left), state: "uncertain", slot } };
}

function inPlaceAgain(left: Worker): Worker {
  const { leftAt: _, leftWhy: __, closing: ___, astray: ____, slot: _____, ...rest } = left;
  return rest;
}

// Somebody resumed a worker that had left. It runs whatever we say, so it gets its place back when nobody has it. If not,
// its row says that it is astray, and nothing new starts in its folder. The same when a person gave its phase away.
export function cameBack(crews: Crews, left: Worker): Worker {
  if (left.closing?.takenOver) return { ...left, astray: true };
  const slot = left.kind === "execute" ? freeSlots(crews)[0] : undefined;
  const back: Worker = { ...inPlaceAgain(left), state: "started", ...(slot !== undefined && { slot }) };
  const fits = !clashWith(crews, back) && !releasing(crews, left) && !claimedBy(crews, back) && (left.kind === "babysit" || slot !== undefined);
  return fits ? back : { ...left, astray: true };
}

export function freeSlots({ workers }: Pick<Crews, "workers">): number[] {
  const phases = workers.filter((worker) => occupies(worker) && takesSlot(worker));
  const taken = new Set(phases.map(({ slot }) => slot));
  const all = Array.from({ length: MACHINE_WORKERS }, (_, at) => at + 1);
  // After a move from the old files a worker may have no number. It counts all the same.
  return all.filter((slot) => !taken.has(slot)).slice(0, Math.max(0, MACHINE_WORKERS - phases.length));
}

function unpromisedSlot(crews: Crews, now: number): number | undefined {
  const offers = advanceQueue(crews.queue, line(crews, now)).places.filter(({ offeredUntil }) => offeredUntil !== undefined);
  return freeSlots(crews).at(offers.length);
}

function line(crews: Crews, now: number): Line<Waiting> {
  return {
    free: freeSlots(crews).length,
    now,
    waits: ({ crew }) => {
      const run = crews.runs.find(({ id }) => id === crew);
      return run?.state === "running" && run.overseer !== undefined && fullCrew(crews, run, { kind: "execute" }) === undefined;
    },
  };
}
