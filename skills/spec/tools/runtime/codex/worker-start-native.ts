import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { terminalWord } from "../../launch/request";
import { sameSource } from "../identity";
import type { CodexSource, SessionRef } from "../sessions";
import { nativeRoot, codexSession } from "./decode";

export type WorkerInput = [{ type: "text"; text: string }, { type: "skill"; name: "spec"; path: string }];
type WorkerRequest =
  | { method: "thread/start"; cwd: string; ephemeral: false }
  | { method: "thread/read"; threadId: string; includeTurns: boolean }
  | { method: "thread/name/set"; threadId: string; name: string }
  | { method: "turn/start"; threadId: string; input: WorkerInput }
  | { method: "thread/turns/list"; threadId: string; limit: 2; sortDirection: "desc" }
  | { method: "thread/items/list"; threadId: string; turnId: string; limit: 1; sortDirection: "asc" };

export interface WorkerStartRpc {
  readonly source: CodexSource;
  request(request: WorkerRequest, signal: AbortSignal, accepted?: (frame: string) => void, current?: () => boolean): Promise<Result<unknown>>;
}

export interface NativeStart {
  rpc: WorkerStartRpc;
  source: CodexSource;
  cwd: string;
  signal: AbortSignal;
  stage?: string;
  partialSession?: SessionRef;
  created?: { id: string; history: unknown; session: unknown; source: unknown };
}

// Admission crosses five authority transactions. A single RPC deadline cannot
// cover their combined Git, roster, controller and native readbacks.
export function launchWindow(ports: WorkerStartRpc & { cancel?: AbortSignal }, source: CodexSource, cwd: string,
  scoped: boolean, deadline = AbortSignal.timeout) {
  const timeout = deadline(scoped ? 60_000 : 15_000);
  const signal = ports.cancel ? AbortSignal.any([timeout, ports.cancel]) : timeout;
  const expired = Promise.withResolvers<Result<never>>();
  const abort = () => expired.resolve({ ok: false, reason: "launch interrupted" });
  signal.addEventListener("abort", abort, { once: true });
  const native: NativeStart & { stage: string } = {
    source, cwd, signal, stage: "reservation check",
    rpc: {
      get source() { return ports.source; },
      request: request => Promise.race([ports.request(request, signal), expired.promise]),
    },
  };
  function held() {
    const cause = timeout.aborted ? "timed out" : signal.aborted ? "cancelled" : "unverified";
    return { ok: false, partialSession: native.partialSession,
      reason: "Crew held at " + native.stage + " (" + cause + "). Keep the slot and check the original worker. Do not resend." } as const;
  }
  return { native, held, expired: expired.promise, close: () => signal.removeEventListener("abort", abort) };
}

function check(valid: unknown): asserts valid {
  if (!valid) throw Error("unverified worker launch");
}

function token(s: unknown): s is string {
  return typeof s === "string" && terminalWord(s) && s.trim() === s;
}

async function call(ctx: NativeStart, request: WorkerRequest) {
  const { rpc, signal, source } = ctx;
  signal.throwIfAborted();
  check(sameSource(source, rpc.source));
  const reply = await rpc.request(structuredClone(request), signal);
  signal.throwIfAborted();
  check(sameSource(source, rpc.source) && reply.ok && isRecord(reply.value));
  return reply.value;
}

function root(ctx: NativeStart, result: Record<string, unknown>, id: string) {
  const t = result.thread;
  check(isRecord(t) && nativeRoot(t));
  const decoded = codexSession(result, id, ctx.source, new Date().toISOString());
  check(decoded.ok && decoded.value.cwd === ctx.cwd);
  return decoded.value;
}

export async function createWorkerRoot(ctx: NativeStart, excluded: readonly string[], inspect?: (reply: Record<string, unknown>) => void): Promise<SessionRef> {
  ctx.stage = "thread/start";
  const result = await call(ctx, { method: "thread/start", cwd: ctx.cwd, ephemeral: false });
  const t = result.thread;
  check(result.cwd === ctx.cwd && isRecord(t) && token(t.id) && !excluded.includes(t.id)
    && Array.isArray(t.turns) && !t.turns.length && t.name == null);
  const fresh = root(ctx, result, t.id);
  check(fresh.status === "idle");
  ctx.created = { id: t.id, history: t.historyMode, session: t.sessionId, source: t.source };
  inspect?.(result);
  return fresh.ref;
}

async function turns(ctx: NativeStart, threadId: string) {
  const { data, nextCursor } = await call(ctx, { method: "thread/turns/list", threadId, limit: 2, sortDirection: "desc" });
  check(Array.isArray(data) && nextCursor === null);
  return data;
}

export async function checkEmptyRoot(ctx: NativeStart, threadId: string, name?: string) {
  ctx.stage = name ? "named worker history" : "new worker history";
  const pin = ctx.created;
  check(pin?.id === threadId);
  const paginated = pin.history === "paginated";
  check(paginated || pin.history === undefined || pin.history === "legacy");
  // On a fresh paginated root a full read materializes the history. The
  // standalone listing can refuse until then. Neither error proves vacancy.
  const read = await call(ctx, { method: "thread/read", threadId, includeTurns: paginated });
  const fresh = root(ctx, read, threadId);
  const t = read.thread;
  check(isRecord(t) && fresh.status === "idle" && fresh.name === name && t.historyMode === pin.history);
  if (!paginated) return check(!(await turns(ctx, threadId)).length);
  check(pin.session === threadId && t.sessionId === pin.session && t.source === pin.source
    && typeof t.createdAt === "number" && Number.isSafeInteger(t.createdAt) && t.ephemeral === false
    && t.name === (name ?? null) && Array.isArray(t.turns) && t.turns.length === 0);
}

export async function verifyUnsentRoot(ctx: NativeStart, id: string, title: string) {
  const read = await call(ctx, { method: "thread/read", threadId: id, includeTurns: true });
  const t = read.thread;
  const session = root(ctx, read, id);
  if (!isRecord(t) || session.status !== "idle" || (session.name && session.name !== title)
    || !Array.isArray(t.turns) || t.turns.length !== 0) return false;
  ctx.created = { id, history: t.historyMode, session: t.sessionId, source: t.source };
  await checkEmptyRoot(ctx, id, session.name);
  return true;
}

export async function nameWorker(ctx: NativeStart, threadId: string, name: string) {
  ctx.stage = "worker naming";
  const ack = await call(ctx, { method: "thread/name/set", threadId, name });
  check(!Object.keys(ack).length);
}

export function assignmentDigest(input: WorkerInput) {
  return Bun.SHA256.hash(JSON.stringify([input[0].text, input[1].path]), "hex");
}

async function verifyInput(ctx: NativeStart, threadId: string, turnId: string, digest: string) {
  // The daemon can acknowledge a turn before its first item becomes visible.
  // Poll that turn only. Never resend an acknowledged assignment.
  const read = () => call(ctx, { method: "thread/items/list", threadId, turnId, limit: 1, sortDirection: "asc" });
  let page = await read();
  while (Array.isArray(page.data) && page.data.length === 0 && page.nextCursor === null) {
    await Bun.sleep(200);
    page = await read();
  }
  check(Array.isArray(page.data) && page.data.length === 1 && (page.nextCursor === null || token(page.nextCursor)));
  const [row] = page.data;
  check(isRecord(row) && row.turnId === turnId && isRecord(row.item) && token(row.item.id) && row.item.type === "userMessage");
  const { content } = row.item;
  check(Array.isArray(content) && content.length === 2 && isRecord(content[0]) && isRecord(content[1]));
  const { text_elements, textElements, ...message } = content[0];
  check(typeof message.text === "string" && typeof content[1].path === "string");
  const input: WorkerInput = [{ type: "text", text: message.text }, { type: "skill", name: "spec", path: content[1].path }];
  check(isDeepStrictEqual([message, content[1]], input) && assignmentDigest(input) === digest);
  for (const spans of [text_elements, textElements]) check(spans === undefined || (Array.isArray(spans) && !spans.length));
}

export function issueTask(ctx: NativeStart, threadId: string, input: WorkerInput) {
  ctx.stage = "turn/start and acknowledgement";
  return call(ctx, { method: "turn/start", threadId, input });
}

export async function acknowledgeTask(ctx: NativeStart, threadId: string, name: string, digest: string, reply: ReturnType<typeof issueTask>) {
  const { turn } = await reply;
  check(isRecord(turn) && token(turn.id) && turn.status === "inProgress");
  return confirmTask(ctx, threadId, name, turn.id, digest);
}

export function sendWorkerTask(ctx: NativeStart, threadId: string, name: string, input: WorkerInput) {
  return acknowledgeTask(ctx, threadId, name, assignmentDigest(input), issueTask(ctx, threadId, input));
}

export async function recoverTask(ctx: NativeStart, threadId: string, name: string, digest: string) {
  // Its only turn and that turn's input say which launch this is. Whether the worker still runs or was unloaded is
  // judged later, like for any other worker.
  const [first, ...more] = await turns(ctx, threadId);
  check(isRecord(first) && token(first.id) && !more.length);
  await verifyInput(ctx, threadId, first.id, digest);
  const { thread } = await call(ctx, { method: "thread/read", threadId, includeTurns: false });
  check(isRecord(thread) && nativeRoot(thread) && thread.id === threadId && thread.name === name && thread.cwd === ctx.cwd);
  return first.id;
}

async function confirmTask(ctx: NativeStart, threadId: string, name: string, id: string, digest: string) {
  ctx.stage = "first input readback";
  await verifyInput(ctx, threadId, id, digest);
  ctx.stage = "first turn readback";
  const read = await call(ctx, { method: "thread/read", threadId, includeTurns: false });
  const active = root(ctx, read, threadId);
  const rows = await turns(ctx, threadId);
  check(active.name === name && rows.length === 1 && isRecord(rows[0]) && rows[0].id === id);
  const { status } = rows[0];
  check(active.status === "busy" ? status === "inProgress" : status === "completed" || status === "failed" || status === "interrupted");
  return id;
}
