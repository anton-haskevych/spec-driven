import { isAbsolute } from "node:path";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import type { CodexSource, RuntimeSession } from "../sessions";

export const PAGE_SIZE = 100;

export function nativeRoot(thread: Record<string, unknown>): boolean {
  const { parentThreadId, forkedFromId, attachedToThreadId, threadSource, source, ephemeral } = thread;
  if (parentThreadId !== null || forkedFromId !== null || attachedToThreadId != null || ephemeral === true) return false;
  if (source !== "cli" && source !== "vscode" && source !== "exec") return false;
  if (source === "vscode" && ephemeral === false) {
    return threadSource === null || (validId(threadSource) && threadSource !== "subagent");
  }
  return threadSource === "user";
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

export interface LoadedPage {
  ids: string[];
  next?: string;
}

export function loadedPage(value: unknown): Result<LoadedPage> {
  if (!isRecord(value) || !Array.isArray(value.data) || value.data.length > PAGE_SIZE || !value.data.every(validId)) {
    return { ok: false, reason: "invalid Codex loaded page" };
  }
  if (value.nextCursor !== null && !validId(value.nextCursor)) {
    return { ok: false, reason: "invalid Codex page cursor" };
  }
  return { ok: true, value: { ids: value.data, ...(typeof value.nextCursor === "string" ? { next: value.nextCursor } : {}) } };
}

export function codexSession(value: unknown, expectedId: string, source: CodexSource, observedAt: string): Result<RuntimeSession> {
  const decoded = loadedSession(value, expectedId, source, observedAt);
  if (!decoded.ok) return decoded;
  return decoded.value ? { ok: true, value: decoded.value } : { ok: false, reason: "Codex thread is not loaded" };
}

export function loadedSession(value: unknown, expectedId: string, source: CodexSource, observedAt: string): Result<RuntimeSession | undefined> {
  const t = isRecord(value) && isRecord(value.thread) ? value.thread : undefined;
  if (!t || t.id !== expectedId || typeof t.cwd !== "string" || !isAbsolute(t.cwd) || typeof t.updatedAt !== "number" || !Number.isSafeInteger(t.updatedAt)) {
    return { ok: false, reason: "invalid Codex thread metadata" };
  }
  const parent = spawnParent(t, expectedId);
  if (!parent.ok) return parent;
  const changedAt = new Date(t.updatedAt * 1000);
  if (!Number.isFinite(changedAt.getTime())) return { ok: false, reason: "invalid Codex thread timestamp" };
  if (isRecord(t.status) && t.status.type === "notLoaded" && !("activeFlags" in t.status)) return { ok: true, value: undefined };
  const state = threadState(t.status);
  if (!state.ok) return state;
  return { ok: true, value: {
    ref: { source, id: expectedId }, cwd: t.cwd, ...state.value, observedAt,
    changedAt: changedAt.toISOString(), changedFrom: "updatedAt",
    ...(parent.value ? { parent: { source, id: parent.value } } : {}),
    ...(typeof t.name === "string" && t.name ? { name: t.name } : {}),
  } };
}

export function spawnParent(thread: Record<string, unknown>, id: string): Result<string | undefined> {
  const { parentThreadId: parent, forkedFromId: fork, source, threadSource } = thread;
  const invalid = { ok: false, reason: "inconsistent Codex thread ancestry" } as const;
  if (fork != null && (!validId(fork) || fork === id)) return invalid;
  const subAgent = isRecord(source) ? source.subAgent : undefined;
  const spawn = isRecord(subAgent) ? subAgent.thread_spawn : undefined;
  if (parent == null) return spawn === undefined ? { ok: true, value: undefined } : invalid;
  if (!validId(parent) || parent === id || (fork != null && fork !== parent) || thread.attachedToThreadId != null) return invalid;
  if (threadSource != null && threadSource !== "subagent") return invalid;
  if (!isRecord(spawn) || spawn.parent_thread_id !== parent) return invalid;
  return { ok: true, value: parent };
}

function threadState(value: unknown): Result<Pick<RuntimeSession, "status" | "attention">> {
  if (!isRecord(value)) return { ok: false, reason: "missing Codex thread status" };
  if (value.type === "idle") return { ok: true, value: { status: "idle" } };
  if (value.type === "systemError") return { ok: true, value: { status: "busy", attention: "error" } };
  if (value.type !== "active" || !Array.isArray(value.activeFlags)) return { ok: false, reason: "unknown Codex thread state" };
  if (!value.activeFlags.every((flag) => flag === "waitingOnApproval" || flag === "waitingOnUserInput")) {
    return { ok: false, reason: "unknown Codex attention flag" };
  }
  const attention = value.activeFlags.includes("waitingOnApproval") ? "approval" : value.activeFlags.includes("waitingOnUserInput") ? "input" : undefined;
  return { ok: true, value: { status: "busy", ...(attention ? { attention } : {}) } };
}
