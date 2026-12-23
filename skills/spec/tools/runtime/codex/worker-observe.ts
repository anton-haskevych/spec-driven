import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
import type { WorkerObservation } from "../../crew/worker-observation";
import { scanWorkerPages, workerToken as token } from "./worker-pages";
import { PAGE_SIZE } from "./decode";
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
