import { occupies, type Worker } from "./crews";

export function independentWorker(waiting: readonly Worker[], active: readonly Worker[]) {
  return waiting.findIndex(worker => !active.some(other => occupies(worker) && occupies(other)
    && ((worker.cwd !== undefined && worker.cwd === other.cwd) || (worker.branch !== undefined && worker.branch === other.branch))));
}
