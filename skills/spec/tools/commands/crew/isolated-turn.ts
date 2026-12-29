import { join } from "node:path";
import { digest } from "../../core/digest";
import { parseJson } from "../../core/json";
import type { AsyncRunner } from "../../core/run";
import type { Carried } from "../../crew/actions/carry-cloud";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";

export const TICK_MS = 5 * 60_000;

export function isolatedTurn(crews: ProjectCrews, runner: AsyncRunner, run: string, by: string, folderOf: (worker: Worker) => string | undefined) {
  return async (worker: Worker, tip?: string): Promise<Carried | undefined> => {
    const cwd = folderOf(worker);
    if (!cwd) throw Error("the worker clone is unavailable");
    const args = [process.execPath, join(import.meta.dir, "coordinator-main.ts"), "--carry", run, by, worker.id, digest([worker, tip])];
    const reply = await runner.run(args, { cwd, timeoutMs: TICK_MS, boundOutput: true });
    const result = parseJson(reply.stdout);
    if (reply.code || !result || typeof result !== "object" || !("kind" in result)) throw Error("the worker turn was interrupted");
    if (result.kind === "busy") return;
    const row = crews.store.read().workers.find(each => each.id === worker.id);
    const at = { worker, ...(tip && { tip }) };
    if (result.kind === "finished") return { ...at, ran: { kind: "finished", row } };
    if ("reason" in result && typeof result.reason === "string") {
      const reason = result.reason;
      if (result.kind === "waiting" && row) return { ...at, ran: { kind: "waiting", row, reason } };
      return { ...at, ran: { kind: result.kind === "refused" ? "refused" : "failed", reason } };
    }
    throw Error("unknown worker turn result");
  };
}
