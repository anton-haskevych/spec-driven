import type { WorkerObserver } from "./support/crew/worker-control";
import type { WorkerHandle } from "../crew/worker-ownership";
import type { WorkerObservation } from "../crew/worker-observation";

export function observer(handle: WorkerHandle, ...samples: Partial<WorkerObservation>[]) {
  const calls: WorkerHandle[] = [];
  const port: WorkerObserver = {
    handle: structuredClone(handle),
    async observe(seen) {
      calls.push(seen);
      const sample = samples[Math.min(calls.length, samples.length) - 1];
      if (!sample) return { ok: false, reason: "unavailable" };
      return { ok: true, value: { handle, newestTurn: handle.turn, activity: "running", ...sample } };
    },
  };
  return { calls, port };
}
