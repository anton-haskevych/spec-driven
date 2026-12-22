import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
import type { WorkerObservation } from "../../crew/worker-observation";
import { scanWorkerPages, workerToken as token } from "./worker-pages";
import { launchTitle } from "../../launch/title";
import type { RuntimeSession } from "../sessions";
import { codexSession, PAGE_SIZE } from "./decode";
import { matchesMessage } from "./terminal-proof";
import type { WorkerInput } from "./worker-start-native";

type ListRequest = { threadId: string; limit: number; cursor?: string } & (
  | { method: "thread/turns/list"; sortDirection: "desc" }
  | { method: "thread/items/list"; turnId: string; sortDirection: "desc" }
  | { method: "thread/backgroundTerminals/list" }
);
type ReadRequest = ListRequest | { method: "thread/read"; threadId: string; includeTurns: false };
type Processes = Pick<NonNullable<WorkerObservation["children"]>, "foreground" | "descendants">;
type CloseOut = Omit<NonNullable<WorkerObservation["completion"]>, "text"> & { verifiedReport?: string };

export interface WorkerReads {
  readonly handle: WorkerHandle;
  readonly assignment?: WorkerInput;
  readonly recovering?: boolean;
  runningItems?(actions: readonly Record<string, unknown>[]): void;
  read(request: ReadRequest, signal: AbortSignal): Promise<Result<unknown>>;
  processes(signal: AbortSignal, actions: readonly Record<string, unknown>[],
    activity: WorkerObservation["activity"]): Promise<Result<Processes & { handle: WorkerHandle }>>;
  closeOut(signal: AbortSignal, final?: string): Promise<Result<CloseOut>>;
}

export type NativeObservation = WorkerObservation & {
  report?: string;
  actionCount?: number;
  singleReply?: { inputId: string; finalId: string };
};

interface Context {
  includeReport: boolean;
  handle: WorkerHandle;
  reads: WorkerReads;
  signal: AbortSignal;
}

type ItemContext = Pick<Context, "handle" | "signal"> & { reads: Pick<WorkerReads, "handle" | "assignment" | "read"> };

function check({ handle, reads, signal }: ItemContext) {
  signal.throwIfAborted();
  if (handle.session.source.runtime !== "codex" || !sameWorker(handle, reads.handle)) throw Error("worker binding changed");
}
async function request(ctx: ItemContext, params: ReadRequest) {
  check(ctx);
  const result = await ctx.reads.read(params, ctx.signal);
  check(ctx);
  if (!result.ok || !isRecord(result.value)) throw Error("worker read unavailable");
  return result.value;
}

async function scan(ctx: ItemContext, params: ListRequest, visit: (row: Record<string, unknown>) => unknown) {
  return scanWorkerPages(cursor => request(ctx, cursor ? { ...params, cursor } : params), params.limit, visit);
}

async function session(ctx: Context): Promise<RuntimeSession> {
  const { session: { id, source }, reservation } = ctx.handle;
  const result = await request(ctx, { method: "thread/read", threadId: id, includeTurns: false });
  const thread = result.thread;
  if (source.runtime !== "codex" || !isRecord(thread) || thread.parentThreadId !== null || thread.forkedFromId !== null
    || thread.attachedToThreadId != null || thread.threadSource === "subagent") throw Error("worker root unverified");
  const { status } = thread;
  if (isRecord(status) && Array.isArray(status.activeFlags) && status.activeFlags.length > (status.type === "active" ? 1 : 0)) throw Error("ambiguous attention");
  const { spec, kind, id: phase } = reservation.target;
  if (ctx.reads.assignment && thread.name !== (kind === "execute" ? launchTitle(spec, kind, phase) : [spec, kind, phase].join(" "))) throw Error("worker name changed");
  const decoded = codexSession(result, id, { runtime: source.runtime, key: source.key }, new Date().toISOString());
  if (!decoded.ok || decoded.value.cwd !== reservation.cwd) throw Error("worker thread unverified");
  return decoded.value;
}

function activity(status: unknown): WorkerObservation["activity"] {
  if (status === "inProgress") return "running";
  if (status === "completed" || status === "failed" || status === "interrupted") return status;
  throw Error("unknown worker turn status");
}

async function turns(ctx: Context, thread: RuntimeSession): Promise<WorkerObservation> {
  const { handle } = ctx;
  const result: WorkerObservation = { handle, newestTurn: "", activity: "unknown" };
  const ids = await scan(ctx, {
    method: "thread/turns/list", threadId: handle.session.id, limit: PAGE_SIZE, sortDirection: "desc",
  }, (row) => {
    const state = activity(row.status);
    if (ctx.reads.assignment && row.error != null) throw Error("failed worker turn");
    if (!token(row.id)) throw Error("invalid worker turn");
    if (!result.newestTurn) {
      result.newestTurn = row.id;
      if (row.id === handle.turn) result.activity = state;
    } else if (state === "running" && result.newestTurn === handle.turn) throw Error("conflicting worker turns");
    return row.id;
  });
  if (result.newestTurn && result.newestTurn !== handle.turn && ids.has(handle.turn)) return result;
  if (!ids.has(handle.turn) || (ctx.reads.assignment && ids.size !== 1)) throw Error("missing worker turn");
  if (thread.attention) result.attention = thread.attention;
  if (thread.attention !== "error" && (thread.status === "busy") !== (result.activity === "running")) throw Error("inconsistent worker activity");
  return result;
}

export function soleWorkerTurn(page: unknown) {
  if (!isRecord(page) || page.nextCursor !== null || !Array.isArray(page.data) || page.data.length !== 1) return;
  const [row] = page.data;
  if (!isRecord(row) || !token(row.id) || row.error != null) return;
  if (row.status === "inProgress" || row.status === "completed") return row.id;
}

async function newestTurn(ctx: Context): Promise<WorkerObservation> {
  const { handle } = ctx;
  const { data, nextCursor } = await request(ctx, {
    method: "thread/turns/list", threadId: handle.session.id, limit: 1, sortDirection: "desc",
  });
  if (!Array.isArray(data) || data.length !== 1 || !isRecord(data[0]) || !token(data[0].id)
    || (nextCursor !== null && ((ctx.reads.assignment && data[0].id === handle.turn) || !token(nextCursor)))) throw Error("latest turn unverified");
  const newestTurn = data[0].id;
  return { handle, newestTurn, activity: newestTurn === handle.turn ? activity(data[0].status) : "unknown" };
}

export function desktopDelivery(item: Record<string, unknown>) {
  return item.type === "functionCallOutput" && item.namespace === "codex_app" && item.name === "send_message_to_thread"
    && typeof item.output === "string" && item.output.trim().startsWith("<codex_delegation>")
    && item.output.trim().endsWith("</codex_delegation>")
    && typeof item.startedAtMs === "number" && Number.isSafeInteger(item.startedAtMs) && item.startedAtMs >= 0
    && typeof item.completedAtMs === "number" && Number.isSafeInteger(item.completedAtMs) && item.completedAtMs >= item.startedAtMs;
}

export async function turnItems(ctx: ItemContext, ordinaryInput?: "continuation" | ((content: unknown) => void)) {
  let inputs = 0;
  let first: unknown, oldest: string | undefined;
  const { turn, session } = ctx.handle;
  const actions: Record<string, unknown>[] = [];
  const history = ctx.reads.assignment && new Bun.CryptoHasher("sha256");
  let newest: string | undefined;
  let final: string | undefined;
  let unphased: string | undefined;
  let inputId: string | undefined;
  let finalId: string | undefined;
  let multiple = false, ambiguous = false;
  await scan(ctx, {
    method: "thread/items/list", threadId: session.id, turnId: turn, limit: PAGE_SIZE, sortDirection: "desc",
  }, ({ turnId, item }) => {
    if (turnId !== turn || !isRecord(item) || !token(item.type) || !token(item.id)) throw Error("invalid worker item");
    history?.update(JSON.stringify(item));
    newest ??= item.id;
    oldest = item.id;
    if (ctx.reads.assignment && inputId) throw Error("worker input was not first");
    if (item.type === "agentMessage") {
      if (item.phase == null || (item.phase === "final_answer" && finalId)) ambiguous = true;
      if (finalId || item.phase !== "final_answer") multiple = true;
      else finalId = item.id;
      if (typeof item.text !== "string") throw Error("invalid agent message");
      if (item.phase === "final_answer") final ??= item.text;
      else if (item.phase == null) unphased ??= item.text;
      else if (item.phase !== "commentary") throw Error("unknown agent message phase");
    } else if (item.type === "userMessage" || (ordinaryInput && desktopDelivery(item))) {
      inputs++;
      first = item.type === "userMessage" ? item.content : undefined;
      if ((!ordinaryInput && inputId) || (ctx.reads.assignment && !matchesMessage(item.content, ctx.reads.assignment))) throw Error("unassigned input");
      if (!finalId) multiple = true;
      inputId = item.id;
    } else if (item.type !== "reasoning") actions.push(structuredClone(item));
    return item.id;
  });
  if (ordinaryInput) {
    if (!inputId || oldest !== inputId || ctx.reads.assignment) throw Error("missing original assignment");
    if (ordinaryInput !== "continuation") ordinaryInput(first);
  }
  if (ctx.reads.assignment && !inputId) throw Error("missing worker input");
  const singleReply = inputId && finalId && !multiple ? { inputId, finalId } : undefined;
  return { inputs, digest: history?.digest("hex"), finalLatest: !!finalId && newest === finalId, text: final ?? unphased, final: ambiguous ? undefined : final, actions, singleReply };
}

async function cleanup(ctx: Context, activity: WorkerObservation["activity"],
  actions: readonly Record<string, unknown>[]): Promise<NonNullable<WorkerObservation["children"]>> {
  const { handle, reads, signal } = ctx;
  const ids = await scan(ctx, {
    method: "thread/backgroundTerminals/list", threadId: handle.session.id, limit: PAGE_SIZE,
  }, (row) => row.processId);
  const yielded = ids.size ? "present" : "clear";
  check(ctx);
  const processes = await reads.processes(signal, actions, activity);
  check(ctx);
  if (!processes.ok || !sameWorker(handle, processes.value.handle)) {
    return { yielded, foreground: "unknown", descendants: "unknown" };
  }
  const { foreground, descendants } = processes.value;
  return { foreground, descendants, yielded };
}

async function settled(ctx: Context, read: NativeObservation) {
  const { text, final, finalLatest, actions, singleReply } = await turnItems(ctx);
  const children = await cleanup(ctx, read.activity, actions);
  read.children = children;
  const clear = children.foreground === "clear" && children.yielded === "clear" && children.descendants === "clear";
  if (read.activity !== "completed" || (!clear && !ctx.includeReport)) return;
  if (!text?.trim()) return;
  if (ctx.includeReport) {
    read.report = text;
    read.actionCount = actions.length;
    if (singleReply) read.singleReply = singleReply;
  }
  if (!clear) return;
  check(ctx);
  const proof = await ctx.reads.closeOut(ctx.signal, final);
  check(ctx);
  if (!proof.ok || !sameWorker(ctx.handle, proof.value.handle)) return;
  const { facts } = structuredClone(proof.value);
  if (facts.kind === "execute" && (typeof facts.handedOff !== "boolean" || typeof facts.pushed !== "boolean")) return;
  if (proof.value.verifiedReport && !finalLatest) return;
  read.completion = { handle: ctx.handle, text: proof.value.verifiedReport ?? text, facts };
}

async function inspect(ctx: Context): Promise<NativeObservation> {
  const initial = await session(ctx);
  const read = await turns(ctx, initial);
  if (read.newestTurn !== ctx.handle.turn) return read;
  if (!ctx.reads.recovering && !read.attention && read.activity !== "running") await settled(ctx, read);
  else if (ctx.reads.assignment) {
    const items = await turnItems(ctx);
    if (read.activity === "running" && !read.attention) ctx.reads.runningItems?.(items.actions);
  }

  const current = await session(ctx);
  const fresh = await newestTurn(ctx);
  if (fresh.newestTurn !== ctx.handle.turn) return fresh;
  if (current.attention === "error") return { ...fresh, attention: current.attention };
  if (current.attention !== initial.attention) throw Error("worker attention changed");
  if (fresh.activity !== read.activity || current.status !== initial.status
    || current.changedAt !== initial.changedAt) throw Error("worker changed during observation");
  return read;
}

export async function observeWorker(
  handle: WorkerHandle, reads: WorkerReads, cancel?: AbortSignal, includeReport = false,
): Promise<Result<NativeObservation>> {
  const timeout = AbortSignal.timeout(10_000);
  const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
  const deadline = Promise.withResolvers<never>();
  const abort = () => deadline.reject(Error("worker observation timed out"));
  signal.addEventListener("abort", abort, { once: true });
  try {
    const ctx = { handle: structuredClone(handle), reads, signal, includeReport };
    const value = await Promise.race([inspect(ctx), deadline.promise]);
    check(ctx);
    if (!sameWorker(ctx.handle, handle)) throw Error("worker changed during observation");
    return { ok: true, value };
  } catch {
    return { ok: false, reason: signal.aborted ? "worker observation cancelled or timed out" : "worker evidence unverified" };
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
