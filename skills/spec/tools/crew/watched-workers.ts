import type { Liveness } from "../runtime/liveness";
import { describeNeed, needOf } from "./rules/worker-need";
import { digest } from "../core/digest";
import { type Facts } from "./wait-state";
import type { HostReading } from "../runtime/worker-host";

export type WorkerDetails = Pick<HostReading, "sessionId" | "cwd" | "waitingFor" | "turnEnded">;

export interface WatchedWorker extends WorkerDetails {
  id: string;
  title: string;
  liveness: Liveness;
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
