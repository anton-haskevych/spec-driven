import type { HeldClaim } from "../claims/rules";
import type { CrewDeps } from "./deps";
import { closedLaunches, readCodex, readWorkers } from "./gather-liveness";
import { awaitingMergeBack, holdsOf, type Hold } from "./holds";
import { machineIndex } from "./machine-index";
import { participant, type participants, type RecordedLaunch } from "./machine-participants";
import type { Pick } from "./pick";
import type { ReservedWorker } from "./reservations-document";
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
  awaitingMerge: Pick[];
  readings: WorkerReadings;
}

export function currentReadings(deps: CrewDeps, repository: string, codex: readonly CodexReading[] = []): WorkerReadings {
  const home = deps.machine?.automatic ? machineIndex(deps.machine.directory(repository))?.claudeHome : undefined;
  return readWorkers(deps, home, codex);
}

// What occupies one project's work right now. Every caller judges its records here.
export function heldWork(deps: CrewDeps, repository: string, records: ProjectRecords,
  codex: readonly CodexReading[] = [], claims: readonly HeldClaim[] = []): HeldWork {
  const readings = currentReadings(deps, repository, codex);
  return { readings, holds: holdsOf({ ...records, claims }, readings, closedLaunches(repository)), awaitingMerge: awaitingMergeBack(records) };
}

// Asking Codex can take seconds, so callers ask only when an answer could change what they do.
export function askCodex(deps: CrewDeps, repository: string, { workers, launches }: ProjectRecords): Promise<CodexReading[]> {
  return readCodex(deps, { workers: new Map([[repository, [...workers]]]), launches: new Map(launches.map((row, i) => [String(i), row])) });
}
