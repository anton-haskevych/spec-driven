import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { PAGE_SIZE, spawnParent } from "./decode";
import type { WorkerReads } from "./worker-observe";
import { scanWorkerPages, workerToken } from "./worker-pages";

type Row = Record<string, unknown>;
type Thread = { id: string; cwd: string };
type Read = Parameters<WorkerReads["read"]>[0];

export const workerSources = ["cli", "vscode", "exec", "appServer", "subAgent", "subAgentReview",
  "subAgentCompact", "subAgentThreadSpawn", "subAgentOther", "unknown"];

export type WorkerHistory = (request: Read | ({ method: "thread/list"; archived: boolean; limit: number;
  sourceKinds: string[]; modelProviders: string[]; cursor?: string } & (
    { ancestorThreadId: string } | { includedThreadIds: string[] }
  )), signal: AbortSignal) => ReturnType<WorkerReads["read"]>;

function exited(item: Row, cwd: string) {
  return item.cwd === cwd && typeof item.command === "string" && !!item.command.trim()
    && (item.processId === null || workerToken(item.processId))
    && (item.source === "agent" || item.source === "unifiedExecStartup" || item.source === "unifiedExecInteraction")
    && Number.isSafeInteger(item.exitCode)
    && (item.status === "completed" ? item.exitCode === 0 : item.status === "failed" && item.exitCode !== 0);
}

function milliseconds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function workerActions(thread: Thread, actions: readonly Row[]) {
  const helpers = new Set<string>();
  let commands = 0;
  for (const item of actions) {
    if (item.type === "commandExecution") {
      if (!exited(item, thread.cwd)) return;
      commands++;
    } else if (item.type === "mcpToolCall") {
      if (!workerToken(item.server) || !workerToken(item.tool)) return;
      if (item.status !== "completed" && item.status !== "failed") return;
    } else if (item.type === "sleep") {
      if (!milliseconds(item.durationMs) || !milliseconds(item.startedAtMs)
        || !milliseconds(item.completedAtMs) || item.completedAtMs < item.startedAtMs) return;
    } else if (item.type === "collabAgentToolCall") {
      const targets = item.receiverThreadIds;
      if (typeof item.tool !== "string" || !["spawnAgent", "wait", "sendMessage", "sendInput", "listAgents",
        "closeAgent", "resumeAgent", "followupTask", "interruptAgent"].includes(item.tool)) return;
      if (item.senderThreadId !== thread.id || item.status !== "completed" || !Array.isArray(targets)
        || !targets.every(workerToken) || targets.includes(thread.id) || !isRecord(item.agentsStates)
        || (item.tool === "spawnAgent" && targets.length !== 1)) return;
      if (item.tool === "spawnAgent") helpers.add(targets[0]!);
    } else if (item.type === "subAgentActivity") {
      if (typeof item.kind !== "string" || !["started", "interacted", "completed", "interrupted"].includes(item.kind)) return;
      if (!workerToken(item.agentThreadId) || item.agentThreadId === thread.id) return;
      helpers.add(item.agentThreadId);
    } else if (item.type !== "plan" && item.type !== "webSearch" && item.type !== "imageView"
      && !(item.type === "fileChange" && item.status === "completed")) return;
  }
  return { commands, helpers };
}

export async function descendants(read: WorkerHistory, id: string, signal: AbortSignal, expectedArchive?: boolean) {
  const rows = new Map<string, Row>();
  for (const archived of [false, true]) {
    await scanWorkerPages(async cursor => {
      const result = await read({ method: "thread/list", ancestorThreadId: id, archived, cursor,
        sourceKinds: workerSources, modelProviders: [], limit: PAGE_SIZE }, signal);
      if (result.ok && !signal.aborted) return result.value;
    }, PAGE_SIZE, row => {
      if (expectedArchive !== undefined && archived !== expectedArchive) throw Error("unexpected helper archive state");
      if (!workerToken(row.id) || row.id === id || rows.has(row.id)) throw Error("invalid worker descendant");
      rows.set(row.id, row);
      return row.id;
    });
  }
  return rows;
}

export async function helperActions(read: WorkerHistory, threadId: string, signal: AbortSignal, purpose: "shutdown" | "result") {
  const turns = await scanWorkerPages(async cursor => {
    const result = await read({ method: "thread/turns/list", threadId, sortDirection: "desc", limit: PAGE_SIZE, cursor }, signal);
    if (result.ok) return result.value;
  }, PAGE_SIZE, row => row.status === "completed" && row.error == null && row.id);
  return turns.size ? turnActions(read, threadId, turns, signal, purpose) : undefined;
}

export async function turnActions(read: WorkerHistory, threadId: string, turns: Iterable<string>, signal: AbortSignal, purpose: "shutdown" | "result") {
  const items: Row[] = [];
  for (const turnId of turns) {
    let final = false, invalid = false;
    const seen = await scanWorkerPages(async cursor => {
      const result = await read({ method: "thread/items/list", threadId, turnId, sortDirection: "desc", limit: PAGE_SIZE, cursor }, signal);
      if (result.ok) return result.value;
    }, PAGE_SIZE, row => {
      if (row.turnId !== turnId || !isRecord(row.item)) throw Error("invalid helper history");
      const { type, phase, text } = row.item;
      if (type === "agentMessage" && phase === "final_answer") {
        if (final || typeof text !== "string" || !text.trim()) invalid = true;
        final = true;
      } else if (type !== "userMessage" && type !== "agentMessage" && type !== "reasoning") items.push(row.item);
      return row.item.id;
    });
    if (!seen.size || (purpose === "result" && (!final || invalid))) return;
  }
  return items;
}

async function helper(read: WorkerHistory, listed: Row, parent: Thread, signal: AbortSignal) {
  const id = listed.id;
  if (!workerToken(id)) return;
  const metadata = async () => {
    const result = await read({ method: "thread/read", threadId: id, includeTurns: false }, signal);
    const t = result.ok && isRecord(result.value) && result.value.thread;
    if (!isRecord(t) || !Number.isSafeInteger(t.createdAt) || !Number.isSafeInteger(t.updatedAt)
      || t.id !== id || t.cwd !== parent.cwd || t.ephemeral !== false || t.attachedToThreadId != null
      || t.forkedFromId !== listed.forkedFromId || t.parentThreadId !== listed.parentThreadId
      || t.sessionId !== listed.sessionId || t.createdAt !== listed.createdAt || t.updatedAt !== listed.updatedAt
      || !isDeepStrictEqual(t.source, listed.source) || !isDeepStrictEqual(t.status, { type: "idle" })) return;
    const origin = spawnParent(t, id);
    return origin.ok && origin.value === parent.id;
  };
  if (!await metadata()) return;
  const items = await helperActions(read, id, signal, "result");
  const terminals = await scanWorkerPages(async cursor => {
    const result = await read({ method: "thread/backgroundTerminals/list", threadId: id, cursor, limit: PAGE_SIZE }, signal);
    if (result.ok) return result.value;
  }, PAGE_SIZE, row => row.processId);
  if (!items || !await metadata() || signal.aborted) return;
  return { actions: workerActions({ id, cwd: parent.cwd }, items), terminal: terminals.size > 0 };
}

// A terminal handle is not a PID. Even a complete command history cannot rule out detached OS children.
export async function ordinaryActivity(handle: WorkerHandle, actions: readonly Row[], read: WorkerHistory, signal: AbortSignal) {
  const root = { id: handle.session.id, cwd: handle.reservation.cwd };
  const summary = workerActions(root, actions);
  const children = await descendants(read, root.id, signal);
  const expected = new Map<string, string>();
  const foreground = summary?.commands ? "clear" : "unknown";
  const held = (reason: string, descendants: "present" | "unknown" = "unknown") =>
    ({ reason, foreground, descendants } as const);
  let commands = summary?.commands ?? 0;
  let terminal = false;
  for (const id of summary?.helpers ?? []) expected.set(id, root.id);
  for (const [id, parent] of expected) {
    const row = children.get(id);
    if (!row || row.parentThreadId !== parent || row.sessionId !== root.id || row.cwd !== root.cwd) return held("helper ancestry unverified");
    const result = await helper(read, row, { id: parent, cwd: root.cwd }, signal);
    if (!result?.actions) return held("helper activity unverified");
    terminal ||= result.terminal;
    commands += result.actions.commands;
    for (const nested of result.actions.helpers) {
      if (expected.has(nested) || nested === root.id) return held("helper ancestry unverified");
      expected.set(nested, id);
    }
  }
  if (expected.size !== children.size) return held("helper coverage unverified");
  if (terminal) return held("helper terminal present", "present");
  if (!summary || !commands) return held("worker actions unverified");
  const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
  return held(count(commands, "command") + ", " + count(expected.size, "helper") + ", OS descendants unverified");
}
