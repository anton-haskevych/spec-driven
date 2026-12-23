import { basename } from "node:path";
import { describeLiveness, type Liveness } from "../runtime/liveness";
import type { CrewDeps } from "./deps";
import { closedLaunches } from "./gather-liveness";
import { askCodex, currentReadings, readRecords, type Records } from "./held-work";
import { launchRowOf, reservationHold, rowLiveness } from "./holds";
import { reservationOf } from "./reservations-document";
import type { LaunchedEntry } from "./run-state";
import { digest } from "../core/digest";
import { type Facts } from "./wait-state";
import type { HostReading } from "../runtime/worker-host";
import { readingOf, type CodexReading, type WorkerReadings } from "./worker-facts";

export type WorkerDetails = Pick<HostReading, "sessionId" | "cwd" | "waitingFor" | "turnEnded">;

export interface WatchedWorker extends WorkerDetails {
  id: string;
  title: string;
  liveness: Liveness;
}

export type Need =
  | { kind: "nothing" }
  | { kind: "person"; waitingFor: string }
  | { kind: "turn-ended" }
  | { kind: "ended" | "unknown"; text: string };

// What a worker needs from its overseer. The tick, the wait and the coordinator all decide from this answer.
export function needOf({ liveness, waitingFor, turnEnded }: Pick<WatchedWorker, "liveness" | "waitingFor" | "turnEnded">): Need {
  if (liveness.kind === "ended") return { kind: "ended", text: describeLiveness(liveness) };
  if (liveness.kind === "unknown") return liveness.starting ? { kind: "nothing" } : { kind: "unknown", text: describeLiveness(liveness) };
  if (waitingFor) return { kind: "person", waitingFor };
  return turnEnded ? { kind: "turn-ended" } : { kind: "nothing" };
}

export function describeNeed(need: Need): string {
  if (need.kind === "person") return "waits for " + need.waitingFor;
  if (need.kind === "turn-ended") return "ended its turn and still holds its work";
  return need.kind === "nothing" ? "working" : need.text;
}

// A worker that needs nothing leaves no fact. The reason of an unknown one is left out: it can hold elapsed times.
export function workerFacts(workers: readonly WatchedWorker[]): Facts {
  return new Map(workers.flatMap(worker => {
    const need = needOf(worker);
    if (need.kind === "nothing") return [];
    return [[worker.id, digest([worker.sessionId, need.kind, need.kind === "unknown" ? "" : describeNeed(need)])] as const];
  }));
}

export function workerChange(before: Facts, workers: readonly WatchedWorker[]): string[] {
  const facts = workerFacts(workers);
  return workers.filter(({ id }) => facts.get(id) !== before.get(id)).map(worker => worker.id + " " + worker.title + " · " + describeNeed(needOf(worker)));
}

export interface WatchedRun {
  repository: string;
  // The name of its run file.
  run: string;
  entries: readonly LaunchedEntry[];
}

export function judgeRun({ run, entries, repository }: WatchedRun, records: Records, readings: WorkerReadings): WatchedWorker[] {
  const released = closedLaunches(repository).filter(({ fact }) => fact?.run === basename(run));
  return entries.map(entry => {
    const launch = { ...entry, repository, run };
    const row = records.workers.find(worker => reservationOf(worker).run === run && launchRowOf(worker, [launch]));
    const liveness = row ? reservationHold(row, [launch], readings).liveness : rowLiveness(entry, readings, released);
    return { ...(row && { cwd: reservationOf(row).cwd }), ...readingOf(readings, entry.id), id: entry.id, title: entry.title, liveness };
  });
}

export function watchedNow(deps: CrewDeps, watched: WatchedRun, codex: readonly CodexReading[] = []): WatchedWorker[] {
  const records = readRecords(watched.repository);
  if (typeof records === "string") throw Error(records);
  return judgeRun(watched, records, currentReadings(deps, watched.repository, codex));
}

// Codex answers slowly, so its answers are kept until `renew` asks for new ones. Claude is read every time.
export function runWatcher(deps: CrewDeps, watched: WatchedRun) {
  const ids = new Set(watched.entries.map(entry => entry.id));
  const asksCodex = [...ids].some(id => id.startsWith("codex-"));
  let codex: CodexReading[] | undefined;
  return {
    renew() { codex = undefined; },
    async read(): Promise<WatchedWorker[]> {
      if (asksCodex && !codex) {
        const records = readRecords(watched.repository);
        if (typeof records === "string") throw Error(records);
        codex = await askCodex(deps, watched.repository, records, ids);
      }
      return watchedNow(deps, watched, codex);
    },
  };
}
