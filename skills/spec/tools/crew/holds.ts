import { codexThread } from "../runtime/identity";
import type { HeldClaim } from "../claims/rules";
import { prClaimGroup } from "../claims/pr-claim";
import { parseLaunchTitle } from "../launch/title";
import { describeLiveness, livenessOf, type Liveness } from "../runtime/liveness";
import type { ReleasedLaunch } from "./launch-released";
import type { RecordedLaunch } from "./machine-participants";
import type { Pick as Work } from "./pick";
import type { LaunchedEntry } from "./run-state";
import { receiptId, reservationOf, workerTitle, type ReservedWorker } from "./reservations-document";
import { claimFacts, launchFacts, reservationFacts, type WorkerReadings } from "./worker-facts";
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
    const hold = reservationHold(row, launches, readings);
    return occupying(hold, released.some(({ fact }) => fact?.launchKey === hold.launchKey));
  });
  const claimed = claims.map(held => claimHold(held, readings)).filter(({ liveness }) => liveness.kind !== "ended");
  return [...reservations, ...claimed, ...rowHolds(launches, workers, readings, released)];
}

// Also for an ended worker: its reservation still keeps the target until close-out.
export function reservationHold(row: ReservedWorker, launches: readonly RecordedLaunch[], readings: WorkerReadings): Hold {
  const { launchKey, target, run } = reservationOf(row);
  return { source: "reservation", target, run, workerId: receiptId(row), launchKey,
    liveness: livenessOf(reservationFacts(readings, row, launchRowOf(row, launches)?.at)) };
}

// Also for an ended session: its claim still keeps others off that phase until it is released.
export function claimHold(held: HeldClaim, readings: WorkerReadings): Hold {
  const { claim: { spec, phase, sessionId } } = held;
  const group = prClaimGroup(phase);
  const target: Target = group === undefined ? { kind: "execute", spec, id: phase } : { kind: "babysit", spec, id: group };
  return { source: "claim", target, workerId: sessionId, liveness: livenessOf(claimFacts(readings, held)) };
}

// Rows whose reservation still exists are left out: the reservation speaks for that worker.
export function rowHolds(launches: readonly RecordedLaunch[], workers: readonly ReservedWorker[], readings: WorkerReadings, released: readonly ReleasedLaunch[]): Hold[] {
  return listedRows(launches, workers, readings, released).filter(({ liveness }) => liveness.kind !== "ended");
}

function listedRows(launches: readonly RecordedLaunch[], workers: readonly ReservedWorker[], readings: WorkerReadings, released: readonly ReleasedLaunch[]): Hold[] {
  return launches.filter(entry => !workers.some(row => launchRowOf(row, [entry]))).flatMap(entry => {
    const title = parseLaunchTitle(entry.title);
    if (!title) return [];
    const target: Target = { kind: title.sub === "babysit" ? "babysit" : "execute", spec: title.spec, id: title.phase ?? title.group ?? "" };
    const liveness = rowLiveness(entry, readings, released.filter(({ fact }) => fact?.run === entry.run));
    return [{ source: "row", target, run: entry.run, workerId: entry.id, liveness }];
  });
}

// Every launch and reservation a run still records, ended ones too: they stay until close-out.
export function recordedWork(run: string, records: Pick<HeldRecords, "workers" | "launches">, readings: WorkerReadings, released: readonly ReleasedLaunch[]): Hold[] {
  const workers = records.workers.filter(row => reservationOf(row).run === run);
  const launches = records.launches.filter(entry => entry.run === run);
  return [...workers.map(row => reservationHold(row, launches, readings)), ...listedRows(launches, workers, readings, released)];
}

// A closed launch has ended unless its worker is seen running: the proof went with its reservation.
export function rowLiveness(entry: LaunchedEntry, readings: WorkerReadings, released: readonly ReleasedLaunch[]): Liveness {
  const liveness = livenessOf(launchFacts(readings, entry));
  const closed = released.some(({ fact }) => fact && workerTitle(fact.target) === entry.title
    && (fact.backgroundId === entry.id || fact.session === codexThread(entry.id)));
  return closed && liveness.kind === "unknown" ? { kind: "ended", proof: "not-running" } : liveness;
}

export function launchRowOf(row: ReservedWorker, launches: readonly RecordedLaunch[]): RecordedLaunch | undefined {
  const { repository, run, target } = reservationOf(row);
  return launches.find(entry => entry.repository === repository && entry.run === run
    && entry.id === receiptId(row) && entry.title === workerTitle(target));
}

// Every worker id some record already names.
export function recordedIds({ workers, launches }: Pick<HeldRecords, "workers" | "launches">): Set<string> {
  return new Set([...workers.flatMap(row => receiptId(row) ?? []), ...launches.map(row => row.id)]);
}

// Rows a new launch of this title may replace: nothing holds them and no reservation speaks for them.
export function endedRows(title: string, run: string, { workers, launches }: Pick<HeldRecords, "workers" | "launches">, holds: readonly Hold[]): LaunchedEntry[] {
  return launches.filter(entry => entry.run === run && entry.title === title && !workers.some(row => launchRowOf(row, [entry]))
    && !holds.some(hold => hold.source === "row" && hold.run === run && hold.workerId === entry.id)).map(({ id, at }) => ({ id, title, at }));
}

// Launches still listed that no reservation or closed launch accounts for.
export function unaccountedRows({ workers, launches }: Pick<HeldRecords, "workers" | "launches">): Work[] {
  return launches.filter(entry => !workers.some(row => launchRowOf(row, [entry]))).flatMap(({ title }) => {
    const parsed = parseLaunchTitle(title);
    return parsed?.sub === "execute" && parsed.phase ? [{ spec: parsed.spec, phase: parsed.phase }] : [];
  });
}

function occupying(hold: Hold, closed: boolean): Hold[] {
  const { kind } = hold.liveness;
  return kind === "ended" || (closed && kind !== "running") ? [] : [hold];
}

export function executePicks(holds: readonly Hold[]): Work[] {
  return holds.flatMap(({ target }) => target.kind === "execute" ? [{ spec: target.spec, phase: target.id }] : []);
}

// Who is in the way and whether they still run.
export function describeHolder({ target, liveness, run, workerId }: Hold): string {
  const place = run?.startsWith("run") ? " in " + run : "";
  return workerTitle(target) + ", " + describeLiveness(liveness) + place + (workerId ? " (worker " + workerId + ")" : "") + ".";
}

// The same with what happens next.
export function describeHold(hold: Hold): string {
  const { liveness, source, workerId } = hold;
  const thread = source === "row" && workerId ? codexThread(workerId) : undefined;
  const next = liveness.kind === "running" ? "Tried again when it ends. Nothing to do."
    : liveness.kind === "ended" ? "Its " + source + " was not cleared yet. Next: run crew tick, which closes it out."
      : thread ? "Next: open Codex thread " + thread + " so its shutdown can be read, then try again."
        : "Checked again on the next tick. Nothing to do.";
  return describeHolder(hold) + " " + next;
}
