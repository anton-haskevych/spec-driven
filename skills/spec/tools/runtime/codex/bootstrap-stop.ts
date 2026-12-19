import { isRecord } from "../../core/frontmatter";
import { beforePickup } from "../../crew/pickup-evidence";
import type { WorkerHandle, WorkerReservation } from "../../crew/worker-ownership";
import { launchTitle } from "../../launch/title";
import { LOCAL_CODEX } from "../sessions";
import { nativeRoot, PAGE_SIZE } from "./decode";
import type { ProbeRpc } from "./probe-rpc";
import { workerSources } from "./worker-activity";
import { scanWorkerPages, workerToken } from "./worker-pages";

// Assignment and shutdown have already been verified. Only the original
// unspent admission proves the assigned worker never entered the workflow.
export function bootstrapStop(handle: WorkerHandle, inputs: number, actions: Record<string, unknown>[]) {
  const { reservation: r } = handle;
  if (r.target.kind !== "execute" || inputs !== 1 || !beforePickup(r)) return;
  if (actions.some(action => action.type !== "commandExecution")) return;
  return r.checkout?.admission;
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
