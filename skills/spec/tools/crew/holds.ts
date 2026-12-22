import type { HeldClaim } from "../claims/rules";
import { prClaimGroup } from "../claims/pr-claim";
import { parseLaunchTitle } from "../launch/title";
import { describeLiveness, livenessOf, type Liveness, type WorkerFacts } from "../runtime/liveness";
import type { ReleasedLaunch } from "./launch-released";
import type { RecordedLaunch } from "./machine-participants";
import type { Pick } from "./pick";
import { receiptId, reservationOf, workerTitle, type ReservedWorker } from "./reservations-document";
import { claimFacts, codexThread, launchFacts, reservationFacts, type WorkerReadings } from "./worker-facts";
import type { WorkerReservation } from "./worker-ownership";

type Target = WorkerReservation["target"];

// Something that occupies a phase or PR group. Ended workers hold nothing, so they never become one.
export interface Hold {
  source: "reservation" | "claim" | "row";
  target: Target;
  run?: string;
  workerId?: string;
  launchKey?: string;
  liveness: Liveness;
}

export interface HeldRecords {
  workers: readonly ReservedWorker[];
  launches: readonly RecordedLaunch[];
  claims?: readonly HeldClaim[];
}

// One rule for every record: it holds unless its worker is ended. A closed launch holds only while its
// worker is seen running, because the proof that would end it was cleared with its reservation.
export function holdsOf({ workers, launches, claims = [] }: HeldRecords, readings: WorkerReadings, released: readonly ReleasedLaunch[]): Hold[] {
  const reservations = workers.flatMap(row => {
    const { launchKey, target, run } = reservationOf(row);
    const closed = released.some(({ fact }) => fact?.launchKey === launchKey);
    return holding({ source: "reservation", target, run, workerId: receiptId(row), launchKey },
      reservationFacts(readings, row, launchRowOf(row, launches)?.at), closed);
  });
  const claimed = claims.flatMap(held => {
    const { claim: { spec, phase, sessionId } } = held;
    const group = prClaimGroup(phase);
    const target: Target = group === undefined ? { kind: "execute", spec, id: phase } : { kind: "babysit", spec, id: group };
    return holding({ source: "claim", target, workerId: sessionId }, claimFacts(readings, held), false);
  });
  return [...reservations, ...claimed, ...rowHolds(launches, workers, readings, released)];
}

// Rows whose reservation still exists are left out: the reservation speaks for that worker.
export function rowHolds(launches: readonly RecordedLaunch[], workers: readonly ReservedWorker[], readings: WorkerReadings, released: readonly ReleasedLaunch[]): Hold[] {
  return launches.filter(entry => !workers.some(row => launchRowOf(row, [entry]))).flatMap(entry => {
    const title = parseLaunchTitle(entry.title);
    if (!title) return [];
    const target: Target = { kind: title.sub === "babysit" ? "babysit" : "execute", spec: title.spec, id: title.phase ?? title.group ?? "" };
    const closed = released.some(({ fact }) => fact && fact.run === entry.run && workerTitle(fact.target) === entry.title
      && (fact.backgroundId === entry.id || fact.session === codexThread(entry.id)));
    return holding({ source: "row", target, run: entry.run, workerId: entry.id }, launchFacts(readings, entry), closed);
  });
}

export function launchRowOf(row: ReservedWorker, launches: readonly RecordedLaunch[]): RecordedLaunch | undefined {
  const { repository, run, target } = reservationOf(row);
  return launches.find(entry => entry.repository === repository && entry.run === run
    && entry.id === receiptId(row) && entry.title === workerTitle(target));
}

function holding(record: Omit<Hold, "liveness">, facts: WorkerFacts, closed: boolean): Hold[] {
  const liveness = livenessOf(facts);
  return liveness.kind === "ended" || (closed && liveness.kind !== "running") ? [] : [{ ...record, liveness }];
}

export function executePicks(holds: readonly Hold[]): Pick[] {
  return holds.flatMap(({ target }) => target.kind === "execute" ? [{ spec: target.spec, phase: target.id }] : []);
}

// What dependents wait on: a listed launch may not have merged back yet, also when its worker has ended.
export function awaitingMergeBack({ workers, launches }: Omit<HeldRecords, "claims">): Pick[] {
  return [...launches.flatMap(({ title }) => {
    const parsed = parseLaunchTitle(title);
    return parsed?.sub === "execute" ? [{ spec: parsed.spec, phase: parsed.phase ?? "" }] : [];
  }), ...workers.flatMap(row => {
    const { target } = reservationOf(row);
    return target.kind === "execute" ? [{ spec: target.spec, phase: target.id }] : [];
  })];
}

// Who is in the way, whether they still run, and what happens next.
export function describeHold({ target, liveness, run, workerId, source }: Hold): string {
  const place = run?.startsWith("run") ? " in " + run : "";
  const worker = workerId ? " (worker " + workerId + ")" : "";
  const thread = source === "row" && workerId ? codexThread(workerId) : undefined;
  const next = liveness.kind === "running" ? "Tried again when it ends. Nothing to do."
    : thread ? "Next: open Codex thread " + thread + " so its shutdown can be read, then try again."
      : "Checked again on the next tick. Nothing to do.";
  return workerTitle(target) + ", " + describeLiveness(liveness) + place + worker + ". " + next;
}
