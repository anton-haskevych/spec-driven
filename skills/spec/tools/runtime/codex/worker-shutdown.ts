import { isRecord } from "../../core/frontmatter";
import { spawnParent } from "./decode";
import { descendants, helperActions, workerActions, type WorkerHistory } from "./worker-activity";

type Row = Record<string, unknown>;
// A worker nobody remembers the launch of has no launch key and no saved shutdown to compare.
export interface Stopping { id: string; cwd: string; turn: string; launchKey?: string; shutdown?: string }
type Inspection = { worker: Stopping; read: WorkerHistory; signal: AbortSignal };

function shutdownKey({ id, turn, launchKey }: Stopping, children: Map<string, Row>) {
  const snapshot = [...children].map(([child, row]) => [child, row.parentThreadId, row.updatedAt]).sort();
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([launchKey, id, turn, snapshot]), "hex");
}

// Codex listings and unloaded reads can report the helper's ID where a loaded read reports the root session.
function helperParent(worker: Stopping, id: string, row: Row) {
  if (row.id !== id || row.cwd !== worker.cwd || !Number.isSafeInteger(row.updatedAt)
    || (row.sessionId !== worker.id && row.sessionId !== id)) return;
  const origin = spawnParent(row, id);
  return origin.ok ? origin.value : undefined;
}

export async function captureShutdown(ctx: Inspection) {
  const { worker, read, signal } = ctx;
  const { id } = worker;
  await terminals(ctx, id, false);
  const children = await descendants(read, id, signal);
  for (const [child, row] of children) {
    if (!isRecord(row.status) || row.status.type !== "idle" || !helperParent(worker, child, row)) return;
    await terminals(ctx, child, false);
  }
  signal.throwIfAborted();
  return shutdownKey(worker, children);
}

async function terminals(ctx: Inspection, threadId: string, unloaded: boolean) {
  const result = await ctx.read({ method: "thread/backgroundTerminals/list", threadId, limit: 1 }, ctx.signal);
  if (!result.ok) {
    if (unloaded) return false;
    throw Error("terminal list unavailable for " + threadId);
  }
  const page = result.value;
  if (!isRecord(page) || page.nextCursor !== null || !Array.isArray(page.data)) throw Error("incomplete terminal listing");
  if (page.data.length) throw Error("running terminal for " + threadId);
  return true;
}

function interactionWithParent(item: Row, parent: string) {
  return item.type === "subAgentActivity" && item.kind === "interacted" && item.agentThreadId === parent;
}

async function helper(ctx: Inspection, id: string, row: Row, parent: string) {
  const { read, signal, worker } = ctx;
  const { cwd } = worker;
  if (helperParent(worker, id, row) !== parent) throw Error("helper ancestry unverified for " + id);
  if (!isRecord(row.status) || (row.status.type !== "idle" && row.status.type !== "notLoaded"))
    throw Error("helper still active or unknown: " + id);
  const listed = await terminals(ctx, id, row.status.type === "notLoaded");
  const items = await helperActions(read, id, signal);
  const summary = items && workerActions({ id, cwd }, items.filter(item => !interactionWithParent(item, parent)));
  if (!summary) throw Error("incomplete helper history for " + id);
  const fresh = await read({ method: "thread/read", threadId: id, includeTurns: false }, signal);
  const thread = fresh.ok && isRecord(fresh.value) && fresh.value.thread;
  if (!isRecord(thread) || helperParent(worker, id, thread) !== parent
    || thread.updatedAt !== row.updatedAt || !isRecord(thread.status)
    || thread.status.type !== row.status.type || (!listed && thread.status.type !== "notLoaded"))
    throw Error("helper changed during shutdown: " + id);
  return summary.helpers;
}

export async function verifyShutdown(ctx: Inspection, actions: readonly Row[], unloaded: boolean) {
  const { worker: root, read, signal } = ctx;
  const listed = await terminals(ctx, root.id, unloaded);
  const summary = workerActions(root, actions);
  if (!summary) {
    const invalid = actions.find(item => !workerActions(root, [item]));
    throw Error("worker action unverified: " + (invalid?.type ?? "unknown"));
  }
  const children = await descendants(read, root.id, signal);
  if (!listed && !summary.commands && root.shutdown !== shutdownKey(root, children))
    throw Error("worker terminal shutdown unverified");
  const expected = new Map([...summary.helpers].map(id => [id, root.id]));
  for (const [id, parent] of expected) {
    const row = children.get(id);
    if (!row) throw Error("missing worker helper " + id);
    for (const nested of await helper(ctx, id, row, parent)) {
      if (expected.has(nested) || nested === root.id) throw Error("ambiguous helper ancestry");
      expected.set(nested, id);
    }
  }
  if (children.size !== expected.size) throw Error("unexpected worker helper");
  signal.throwIfAborted();
}
