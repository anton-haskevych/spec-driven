import { isRecord } from "../../core/frontmatter";
import { beforePickup, startupReceipt } from "../../crew/pickup-evidence";
import type { WorkerHandle, WorkerReservation } from "../../crew/worker-ownership";
import { launchTitle } from "../../launch/title";
import { LOCAL_CODEX } from "../sessions";
import { nativeRoot, PAGE_SIZE } from "./decode";
import type { ProbeRpc } from "./probe-rpc";
import { workerSources } from "./worker-activity";
import { scanWorkerPages, workerToken } from "./worker-pages";

export function bootstrapStop(handle: WorkerHandle, inputs: number, actions: Record<string, unknown>[]) {
  const { reservation: r } = handle;
  if (r.target.kind !== "execute" || inputs !== 1 ||
    actions.some(action => action.type !== "commandExecution" && action.type !== "sleep")) return;
  const receipt = startupReceipt(r);
  if (!receipt || receipt === r.checkout?.admission) return receipt;

  // 2.97.3 consumed admission on context. Limit compatibility to that startup
  // failure. Close-out must independently prove unchanged work and ownership.
  const last = actions[0];
  if (last?.type !== "commandExecution" || last.exitCode !== 1 || typeof last.aggregatedOutput !== "string"
    || !last.aggregatedOutput.trimEnd().endsWith("native entry: configured Codex daemon endpoint unavailable")) return;
  const loaded = actions.slice(1).some(action => action.exitCode === 0 && typeof action.aggregatedOutput === "string"
    && action.aggregatedOutput.includes("Assigned checkout: " + r.cwd)
    && action.aggregatedOutput.includes("Verified placement and enrollment."));
  if (loaded) return receipt;
}

export async function missingRoot(rpc: ProbeRpc, r: WorkerReservation) {
  if (!beforePickup(r) || r.target.kind !== "execute" || r.source.runtime !== "codex") return;
  const candidates: string[] = [];
  const name = launchTitle(r.target.spec, r.target.kind, r.target.id);
  await scanWorkerPages(async cursor => {
    const result = await rpc.request("thread/list", { cwd: r.cwd, archived: false, sourceKinds: workerSources,
      modelProviders: [], cursor, limit: PAGE_SIZE });
    if (result.ok) return result.value;
  }, PAGE_SIZE, row => {
    if (row.cwd === r.cwd && row.name === name && workerToken(row.id) && nativeRoot(row)) candidates.push(row.id);
    return row.id;
  });
  const id = candidates[0];
  if (!id || candidates.length !== 1) return;
  const turns = await rpc.request("thread/turns/list", { threadId: id, limit: 2, sortDirection: "desc" });
  const page = turns.ok && turns.value;
  if (!isRecord(page) || page.nextCursor !== null || !Array.isArray(page.data) || page.data.length !== 1) return;
  const [turn] = page.data;
  if (!isRecord(turn) || !workerToken(turn.id) || turn.status !== "completed" || turn.error != null) return;
  return { reservation: r, session: { id, source: LOCAL_CODEX }, turn: turn.id };
}
