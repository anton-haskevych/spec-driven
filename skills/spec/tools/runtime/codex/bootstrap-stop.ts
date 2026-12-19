import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { beforePickup } from "../../crew/pickup-evidence";
import type { WorkerHandle, WorkerReservation } from "../../crew/worker-ownership";
import { launchTitle } from "../../launch/title";
import { LOCAL_CODEX } from "../sessions";
import { nativeRoot, PAGE_SIZE } from "./decode";
import type { ProbeRpc } from "./probe-rpc";
import { workerSources } from "./worker-activity";
import { scanWorkerPages, workerToken } from "./worker-pages";

// The native command result must be the sole action in the bound turn.
// A worker report, including a quoted assets response, is never evidence.
export function bootstrapStop(handle: WorkerHandle, skill: string | undefined, inputs: number, actions: Record<string, unknown>[]) {
  const { reservation: r } = handle;
  if (!skill || r.target.kind !== "execute" || inputs !== 1 || actions.length !== 1 || !beforePickup(r)) return;
  const action = actions[0];
  if (action?.type !== "commandExecution" || action.status !== "completed" || action.exitCode !== 0
    || action.cwd !== r.cwd || typeof action.aggregatedOutput !== "string") return;
  const assets = parseJson(action.aggregatedOutput);
  if (!isRecord(assets) || typeof assets.root !== "string" || !/^\/[a-zA-Z0-9_./-]+$/.test(assets.root)
    || typeof assets.version !== "string" || !assets.version || typeof assets.revision !== "string"
    || !/^sha256:[a-f0-9]{64}$/.test(assets.revision) || assets.revision === r.revision
    || join(assets.root, "skills/spec/SKILL.md") === skill
    || action.command !== "bun " + join(assets.root, "skills/spec/tools/codex.ts") + " --assets") return;
  return Bun.SHA256.hash(JSON.stringify([r.checkout?.bootstrap, handle.turn, action]), "hex");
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
