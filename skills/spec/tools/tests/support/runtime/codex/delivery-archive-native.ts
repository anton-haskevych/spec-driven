import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../../core/frontmatter";
import type { Result } from "../../../../core/result";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import { terminalWord } from "../../../../launch/request";
import { launchTitle } from "../../../../launch/title";
import type { readDelivery } from "./crew-delivery";
import type { Controller, CrewRequest } from "./crew-entry-control";
import { nativeRoot } from "../../../../runtime/codex/decode";
import { observeWorker, type NativeObservation, type WorkerReads } from "../../../../runtime/codex/worker-observe";
import { matchesMessage } from "../../../../runtime/codex/terminal-proof";
import { deliveryInput } from "./worker-start";
import { pendingEvidence } from "./worker-trial";

export type DeliveryReceipt = Extract<Awaited<ReturnType<typeof readDelivery>>, { ok: true }>["value"];
type Read = Parameters<WorkerReads["read"]>[0]
  | { method: "thread/list"; archived: true; cwd: string; limit: 2 }
  | { method: "thread/read"; threadId: string; includeTurns: true };
type Call = Read | { method: "thread/archive"; threadId: string };

export type DeliveryRead = (call: Read, signal: AbortSignal) => Promise<Result<unknown>>;
export type DeliveryRpc = (call: Call, signal: AbortSignal) => Promise<Result<unknown>>;

// No resume, interrupt, terminal control or execution evidence. A receipt
// qualifies only when the entire thread consists of this one tool-free turn.
export function deliveryObservation(request: CrewRequest, controller: Controller, handle: WorkerHandle,
  rpc: DeliveryRead, signal: AbortSignal) {
  const { session: { id: threadId }, reservation } = handle;
  const { cwd, launchKey, target: { spec, id } } = reservation;
  const { branch, head: commit } = request.choices[0]!.assignment;
  const expected = deliveryInput(reservation, branch, commit, controller.installation);
  const name = launchTitle(spec, "execute", id);
  let identity: readonly unknown[] | undefined;
  let continued = false;
  function root(t: unknown) {
    if (!isRecord(t) || !nativeRoot(t) || t.id !== threadId || t.cwd !== cwd || t.name !== name
      || t.ephemeral !== false || !Number.isSafeInteger(t.createdAt)) return false;
    const pin = [t.source, t.threadSource, t.createdAt];
    identity ??= pin;
    return isDeepStrictEqual(identity, pin);
  }

  async function history(archived: boolean, { singleReply }: Pick<NativeObservation, "singleReply">) {
    const read = await rpc({ method: "thread/read", threadId, includeTurns: true }, signal);
    const thread = read.ok && isRecord(read.value) && read.value.thread;
    if (!isRecord(thread) || !root(thread) || !Array.isArray(thread.turns)) return false;
    if (thread.turns.length > 1 && thread.turns.some(t => isRecord(t) && t.id === handle.turn)) continued = true;
    if (!isRecord(thread.status) || thread.status.type !== (archived ? "notLoaded" : "idle")) return false;
    const [only] = thread.turns;
    if (!singleReply || thread.turns.length !== 1 || !isRecord(only) || only.id !== handle.turn
      || only.status !== "completed" || only.error != null || !Array.isArray(only.items)
      || !only.items.every(isRecord)) return false;
    const input = only.items[0];
    const final = only.items.at(-1);
    if (!only.items.slice(1, -1).every(item => item.type === "reasoning" && typeof item.id === "string" && item.id.trim())
      || new Set(only.items.map(item => item.id)).size !== only.items.length
      || input?.type !== "userMessage" || input.id !== singleReply.inputId
      || final?.type !== "agentMessage" || final.id !== singleReply.finalId
      || final.phase !== "final_answer" || final.text !== launchKey) return false;
    if (signal.aborted || !matchesMessage(input.content, expected)) return false;
    return Bun.CryptoHasher.hash("sha256", JSON.stringify([identity, only.items]), "hex");
  }

  async function confirmed(turn: Pick<NativeObservation, "singleReply">) {
    const result = await rpc({ method: "thread/list", archived: true, cwd, limit: 2 }, signal);
    if (signal.aborted || !result.ok || !isRecord(result.value)) return false;
    const { data, nextCursor } = result.value;
    return nextCursor === null && Array.isArray(data) && data.length === 1 && root(data[0])
      && isRecord(data[0].status) && data[0].status.type === "notLoaded" && await history(true, turn);
  }

  async function observe() {
    let singleTurn = true;
    const observed = await observeWorker(handle, {
      handle, ...pendingEvidence(handle),
      async read(call, cancel) {
        const reply = await rpc(call, cancel);
        if (!reply.ok || !isRecord(reply.value) || (call.method === "thread/read" && !root(reply.value.thread)))
          throw Error("delivery changed");
        if (call.method === "thread/turns/list" && (reply.value.nextCursor !== null
          || !Array.isArray(reply.value.data) || reply.value.data.length !== 1)) singleTurn = false;
        if (call.method === "thread/items/list" && Array.isArray(reply.value.data)
          && reply.value.data.some(row => isRecord(row) && isRecord(row.item) && row.item.type === "userMessage"
            && !matchesMessage(row.item.content, expected))) throw Error("delivery input changed");
        return reply;
      },
    }, signal, true);
    if (observed.ok && observed.value.newestTurn !== handle.turn) continued = true;
    if (observed.ok && singleTurn && observed.value.newestTurn === handle.turn && observed.value.activity === "completed"
      && observed.value.actionCount === 0 && observed.value.children?.yielded === "clear"
      && observed.value.report === launchKey && observed.value.singleReply) return observed.value;
  }
  return { observe, history, confirmed, continued: () => continued };
}

// A candidate is only an address for observation. It does not prove acceptance.
export async function deliveryTurn(threadId: string, rpc: DeliveryRead, signal: AbortSignal) {
  const reply = await rpc({ method: "thread/turns/list", threadId, limit: 2, sortDirection: "desc" }, signal);
  if (signal.aborted || !reply.ok || !isRecord(reply.value)) return;
  const { data, nextCursor } = reply.value;
  if (nextCursor !== null || !Array.isArray(data) || data.length !== 1 || !isRecord(data[0])) return;
  const { id, status, error } = data[0];
  if (status === "completed" && error == null && typeof id === "string" && terminalWord(id) && id.trim() === id) return id;
}

export function deliveryArchiveNative(request: CrewRequest, controller: Controller, receipt: DeliveryReceipt,
  rpc: DeliveryRpc, signal: AbortSignal, expectedHistory?: string) {
  const { turn } = receipt;
  const { session: { id: threadId } } = turn.handle;
  const { observe, history, confirmed, continued } = deliveryObservation(request, controller, turn.handle, rpc, signal);

  function matches(digest: string | false) {
    return !!digest && (expectedHistory === undefined || digest === expectedHistory);
  }

  async function ready() {
    return isDeepStrictEqual(await observe(), turn) && matches(await history(false, turn));
  }

  async function archive() {
    const result = await rpc({ method: "thread/archive", threadId }, signal);
    return !signal.aborted && result.ok && isDeepStrictEqual(result.value, {});
  }

  return { ready, archive, confirmed: async () => matches(await confirmed(turn)), continued };
}
