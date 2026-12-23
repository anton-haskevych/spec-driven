import type { HeldClaim } from "../claims/rules";
import type { CrewDeps } from "./deps";
import { closedLaunches, readCodex, readWorkers } from "./gather-liveness";
import type { ClosedWork } from "./closed-work";
import { workersOf } from "./read-workers";
import { describeHold, executePicks, holdsOf, recordedWork, unaccountedRows, type Hold } from "./holds";
import { machineIndex } from "./machine-index";
import { participant, type participants, type RecordedLaunch } from "./machine-participants";
import { rowKey } from "../core/row-key";
import { unlandedReason, type UnlandedPhase } from "./landed-work";
import type { AwaitedWork } from "./pick";
import { unlandedWork, type LandedWorld } from "./read-landed-work";
import { receiptId, reservationOf, type ReservedWorker } from "./reservations-document";
import type { CodexReading, WorkerReadings } from "./worker-facts";

export interface ProjectRecords {
  workers: readonly ReservedWorker[];
  launches: readonly RecordedLaunch[];
}

export function projectRecords({ workers, launches }: NonNullable<ReturnType<typeof participants>>, repository: string): ProjectRecords {
  return { workers: workers.get(repository) ?? [], launches: [...launches.values()].filter(row => row.repository === repository) };
}

export type Records = NonNullable<ReturnType<typeof participant>>;

// One project's crew records, or why they could not be read.
export function readRecords(repository: string): Records | string {
  try {
    return participant(repository, false) ?? "cannot read this project's crew records. Preserve assignments";
  } catch (error) { return "cannot read this project's crew records: " + (error instanceof Error ? error.message : String(error)); }
}

export interface HeldWork {
  holds: Hold[];
  readings: WorkerReadings;
}

export function currentReadings(deps: CrewDeps, repository: string, codex: readonly CodexReading[] = []): WorkerReadings {
  const home = deps.machine?.automatic ? machineIndex(deps.machine.directory(repository))?.claudeHome : undefined;
  return readWorkers(deps, repository, home, codex);
}

// What occupies one project's work right now. Every caller judges its records here.
export function heldWork(deps: CrewDeps, repository: string, records: ProjectRecords,
  codex: readonly CodexReading[] = [], claims: readonly HeldClaim[] = []): HeldWork {
  const readings = currentReadings(deps, repository, codex);
  return { readings, holds: holdsOf({ ...records, claims }, readings, closedLaunches(repository)) };
}

// What one run still records, ended work included. Codex is asked only when there is something to judge.
export async function readRecordedWork(deps: CrewDeps, repository: string, run: string, records: ProjectRecords): Promise<Hold[]> {
  const judge = (codex: readonly CodexReading[] = []) =>
    recordedWork(run, records, currentReadings(deps, repository, codex), closedLaunches(repository));
  const work = judge();
  return work.length ? judge(await askCodex(deps, repository, records)) : work;
}

interface Unlanded {
  projectDir: string;
  repository: string;
  records: ProjectRecords;
  world: LandedWorld;
  specs: Iterable<string>;
}

// Finished work of these specs that is not on their shared branch. Read it after close-out, which records where a worker ended.
export function readUnlanded(deps: CrewDeps, { projectDir, repository, records, world, specs }: Unlanded): UnlandedPhase[] {
  const workers = workersOf(repository);
  const history = { workers: workers.ok ? workers.value : [], listed: unaccountedRows(records) };
  return unlandedWork(world, specs, history, projectDir, deps.runner);
}

// Everybody else at work, without the start that is being checked.
export interface AtWork {
  holds: readonly Hold[];
  // Each claim with what is known of its session, ended ones too.
  claims: readonly Hold[];
  unlanded: readonly UnlandedPhase[];
  awaited: readonly AwaitedWork[];
  closed: ClosedWork;
}

// What dependents wait on: work somebody may still push, then finished work that has not landed.
export function awaitedWork(holds: readonly Hold[], { workers }: Pick<ProjectRecords, "workers">, unlanded: readonly UnlandedPhase[]): AwaitedWork[] {
  const awaited = new Map<string, AwaitedWork>();
  const add = (work: AwaitedWork) => { if (!awaited.has(rowKey(work))) awaited.set(rowKey(work), work); };
  for (const hold of holds) for (const work of executePicks([hold])) add({ ...work, reason: describeHold(hold) });
  for (const { target, run } of workers.map(reservationOf))
    if (target.kind === "execute" && !run.startsWith("independent/"))
      add({ spec: target.spec, phase: target.id, reason: "its launch is not closed yet. Checked again on the next tick. Nothing to do." });
  for (const { spec, phase, landed } of unlanded) add({ spec, phase, reason: unlandedReason(spec, landed) });
  return [...awaited.values()];
}

// Asking Codex can take seconds, so callers ask only when an answer could change what they do.
export function askCodex(deps: CrewDeps, repository: string, { workers, launches }: ProjectRecords, only?: ReadonlySet<string>): Promise<CodexReading[]> {
  const wanted = (id: string | undefined) => !only || (id !== undefined && only.has(id));
  return readCodex(deps, { workers: new Map([[repository, workers.filter(row => wanted(receiptId(row)))]]),
    launches: new Map(launches.filter(({ id }) => wanted(id)).map((row, i) => [String(i), row])) });
}
