import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../../core/frontmatter";
import type { Result } from "../../../../core/result";
import { completedFooter } from "../../../../crew/crew-line";
import type { WorkerControlPort } from "../../crew/worker-control";
import { sameWorker, type WorkerHandle } from "../../../../crew/worker-ownership";
import type { WorkerObservation } from "../../../../crew/worker-observation";
import { launchTitle } from "../../../../launch/title";
import { pending } from "./crew-worker-read";
import { nativeRoot } from "../../../../runtime/codex/decode";
import { descendants, workerSources, type WorkerHistory } from "../../../../runtime/codex/worker-activity";
import { turnItems, type NativeObservation, type WorkerReads } from "../../../../runtime/codex/worker-observe";
import { WorkerProcessReceipt } from "./worker-processes";

interface Binding {
  handle: WorkerHandle;
  assignment: NonNullable<WorkerReads["assignment"]>;
  receipt?: WorkerProcessReceipt;
  groups?: import("./worker-group-coverage").WorkerGroupCoverage;
  footer: string;
  history: WorkerHistory;
  archiveThread(id: string, signal: AbortSignal, current: () => boolean): Promise<Result<unknown>>;
  current(): Promise<boolean>;
}

function identity(thread: unknown, handle: WorkerHandle, archived: boolean) {
  const { session, reservation: { target, cwd } } = handle;
  if (!isRecord(thread) || !nativeRoot(thread) || thread.ephemeral !== false || thread.id !== session.id
    || thread.sessionId !== session.id || thread.cwd !== cwd || !Number.isSafeInteger(thread.createdAt)
    || thread.name !== launchTitle(target.spec, "execute", target.id)
    || !isDeepStrictEqual(thread.status, { type: archived ? "notLoaded" : "idle" })) return;
  return [thread.source, thread.threadSource, thread.createdAt];
}

async function root({ history, handle }: Binding, archived: boolean, signal: AbortSignal) {
  const threadId = handle.session.id;
  const listed = await history({ method: "thread/list", includedThreadIds: [threadId], archived,
    sourceKinds: workerSources, modelProviders: [], limit: 2 }, signal);
  if (!listed.ok || !isRecord(listed.value) || !Array.isArray(listed.value.data)
    || listed.value.nextCursor !== null || listed.value.data.length !== 1) return;
  const pin = identity(listed.value.data[0], handle, archived);
  const current = await history({ method: "thread/read", threadId, includeTurns: false }, signal);
  if (pin && current.ok && isRecord(current.value)
    && isDeepStrictEqual(pin, identity(current.value.thread, handle, archived))) return pin;
}

async function inspect(binding: Binding, archived: boolean, signal: AbortSignal) {
  try { return await snapshot(binding, archived, signal); }
  catch { return; }
}

async function snapshot(binding: Binding, archived: boolean, signal: AbortSignal) {
  const { history, handle, assignment, receipt, footer } = binding;
  const threadId = handle.session.id;
  const pin = await root(binding, archived, signal);
  if (!pin || (!binding.groups && (await descendants(history, threadId, signal)).size)) return;
  const items = await turnItems({ handle, reads: { handle, assignment, read: history }, signal });
  if (!items.digest || !items.finalLatest || !items.final || (!binding.groups && completedFooter(items.final) !== footer)) return;
  if (!archived) {
    const page = await history({ method: "thread/backgroundTerminals/list", threadId, limit: 1 }, signal);
    if (!page.ok || !isRecord(page.value) || !Array.isArray(page.value.data)
      || page.value.data.length || page.value.nextCursor !== null) return;
  }
  const coverage = await binding.groups?.inspect(items.actions, history, signal, archived);
  if (binding.groups && (!coverage || coverage === "present" || !binding.groups.report(items.final, footer))) return;
  const fresh = await history({ method: "thread/read", threadId, includeTurns: false }, signal);
  if (!fresh.ok || !isRecord(fresh.value) || !isDeepStrictEqual(pin, identity(fresh.value.thread, handle, archived))) return;
  const turns = await history({ method: "thread/turns/list", threadId, sortDirection: "desc", limit: 2 }, signal);
  if (!turns.ok || !isRecord(turns.value) || !Array.isArray(turns.value.data) || turns.value.nextCursor !== null
    || turns.value.data.length !== 1) return;
  const [turn] = turns.value.data;
  if (!isRecord(turn) || turn.id !== handle.turn || turn.status !== "completed" || turn.error != null) return;
  if (!binding.groups) {
    const processes = await WorkerProcessReceipt.check(receipt, handle, signal, items.actions, "completed");
    if (!processes.ok || processes.value.foreground !== "clear" || processes.value.descendants !== "clear") return;
  }
  if (signal.aborted) return;
  return { pin, coverage, digest: items.digest, final: items.final };
}

export type ArchivedRead = (reads: WorkerReads, signal: AbortSignal) => Promise<Result<NativeObservation>>;

export function workerArchive(binding: Binding) {
  const { handle, archiveThread } = binding;
  let saved: Awaited<ReturnType<typeof inspect>>;
  let acknowledgment: WorkerObservation["control"];
  const archive: WorkerControlPort["control"] = async (request, signal, fence) => {
    if (saved || !fence || request.action !== "archive" || !sameWorker(handle, request.handle)
      || !await binding.current() || !fence.stillReserved()) return pending;
    saved = await inspect(binding, false, signal);
    if (!saved || signal.aborted || !fence.stillReserved()) return pending;
    const result = await archiveThread(handle.session.id, signal, fence.stillReserved);
    if (!result.ok || !isDeepStrictEqual(result.value, {}) || signal.aborted || !fence.stillReserved()) return pending;
    binding.groups?.acknowledge();
    acknowledgment = { ...request, outcome: "acknowledged" };
    return { ok: true, value: structuredClone(acknowledgment) };
  };
  // Terminal listing requires a loaded thread. Carry its last verified empty
  // observation only across this exact acknowledged transition and unchanged log.
  const archived: ArchivedRead = async (reads, signal) => {
    if (!acknowledgment || !saved || !sameWorker(handle, reads.handle)
      || !isDeepStrictEqual(binding.assignment, reads.assignment)) return pending;
    const proof = await reads.closeOut(signal, saved.final);
    if (!proof.ok || !sameWorker(handle, proof.value.handle) || signal.aborted
      || !isDeepStrictEqual(saved, await inspect(binding, true, signal))) return pending;
    return { ok: true, value: { handle, newestTurn: handle.turn, activity: "completed",
      children: { foreground: "clear", yielded: "clear", descendants: "clear" },
      completion: { ...proof.value, text: proof.value.verifiedReport ?? saved.final } } };
  };
  return { archive, archived, acknowledgment: () => acknowledgment };
}
