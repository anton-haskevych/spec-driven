import { isRecord } from "../../core/frontmatter";
import { PAGE_SIZE } from "./decode";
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

