import { isRecord } from "../../../../core/frontmatter";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import { workerToken } from "../../../../runtime/codex/worker-pages";

type Row = Record<string, unknown>;
type Command = { thread: string; turn: string; item: Row };

export function sameCommand(a: Row, b: Row) {
  return ["id", "processId", "source", "command", "cwd", "startedAtMs"].every(key => a[key] === b[key]);
}

// The worker creator gets command notifications before paginated history
// includes the item. Never infer a start from a completed item or a PID.
export class WorkerCommands {
  private running?: Command;
  private invalid = false;

  disconnect() { this.invalid = true; }
  available() { return !this.invalid; }

  observe(frame: Row, reserved?: string) {
    const { method, params } = frame;
    if (this.invalid || !reserved || (method !== "item/started" && method !== "item/completed")
      || !isRecord(params) || params.threadId !== reserved) return;
    const { item, turnId } = params;
    if (!isRecord(item) || "id" in frame || !workerToken(turnId)) return this.disconnect();
    if (item.type !== "commandExecution") return;
    if (method === "item/completed") {
      const current = this.running;
      if (!current || current.thread !== reserved || current.turn !== turnId || !sameCommand(item, current.item)
        || item.status !== "completed" || item.exitCode !== 0) return this.disconnect();
      this.running = undefined;
      return;
    }
    if (this.running || !workerToken(item.id) || !workerToken(item.processId) || item.source !== "unifiedExecStartup"
      || item.status !== "inProgress" || item.exitCode !== null || item.aggregatedOutput !== null
      || item.completedAtMs != null) return this.disconnect();
    this.running = { thread: reserved, turn: turnId, item: structuredClone(item) };
  }

  actions(handle: WorkerHandle, history: readonly Row[]) {
    if (this.invalid) return;
    const current = this.running;
    if (!current) return history;
    const { thread, turn, item } = current;
    if (thread !== handle.session.id || turn !== handle.turn || item.cwd !== handle.reservation.cwd) return;
    const overlap = history.filter(row => row.id === item.id || (row.type === "commandExecution" && row.status === "inProgress"));
    if (!overlap.length) return [item, ...history];
    if (overlap.length === 1 && overlap[0] === history[0] && overlap[0]?.type === "commandExecution"
      && overlap[0].status === "inProgress" && sameCommand(overlap[0], item)) return history;
  }
}

export function workerHold(stage: string) {
  return { ok: false, reason: "Crew held. Cannot verify " + stage + ". Preserve the worker and slot." } as const;
}
