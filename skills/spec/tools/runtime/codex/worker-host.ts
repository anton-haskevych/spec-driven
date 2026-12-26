import type { SessionReader } from "../read-sessions";
import { LOCAL_CODEX, type SessionSnapshot } from "../sessions";
import { scanLoaded } from "./scan";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import type { LiveSession } from "../../sessions/live";
import type { HostReading, KnownWorker, SendLookup, SendOutcome, StartLookup, StartOutcome, WorkerHost } from "../worker-host";
import { connectDaemon } from "./daemon";
import { spawnParent } from "./decode";
import { threadOf, threadTurns } from "./worker-history";
import { openThreads } from "./open-threads";
import type { ProbeRpc } from "./probe-rpc";
import { findThread, startThread } from "./worker-start";
import { workerRpc } from "./worker-rpc";
import { findInThread, sendToThread } from "./worker-send";
import { workerSignals } from "./worker-signals";
import { codexReadings, endProofOf, threadWords, unreadWorker } from "./worker-status";

// One stream for the whole process, however many crews listen.
let stream: ReturnType<typeof workerSignals> | undefined;
function watchThreads(ids: readonly string[], wake: () => void) {
  const active = stream ?? workerSignals(ids, wake);
  const remove = stream ? active.subscribe(ids, wake) : active.remove;
  stream = active;
  return { ready: active.ready, close() {
    remove();
    if (stream === active && active.empty()) {
      active.close();
      stream = undefined;
    }
  } };
}

type Connect = (timeoutMs?: number) => Promise<Result<ProbeRpc>>;

// One silent thread may cost a decision this much, and not more.
const READ_MS = 5_000;

// Interrupting a turn leaves the terminals it opened running, so they are ended too. Then the thread has to show it.
async function stopThread(rpc: ProbeRpc, threadId: string): Promise<Result<true>> {
  const [last] = await threadTurns(rpc, threadId);
  if (last?.status === "inProgress") {
    const interrupted = await rpc.request("turn/interrupt", { threadId, turnId: last.id });
    if (!interrupted.ok) return interrupted;
  }
  const cleaned = await rpc.request("thread/backgroundTerminals/clean", { threadId });
  if (!cleaned.ok) return cleaned;
  const [now] = await threadTurns(rpc, threadId);
  const left = await rpc.request("thread/backgroundTerminals/list", { threadId, limit: 1 });
  const none = left.ok && isRecord(left.value) && Array.isArray(left.value.data) && !left.value.data.length;
  return now?.status !== "inProgress" && none ? { ok: true, value: true } : { ok: false, reason: "it still works after it was interrupted" };
}

async function isHelper(rpc: ProbeRpc, threadId: string): Promise<Result<boolean>> {
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  if (!read.ok) return read;
  const thread = isRecord(read.value) && read.value.thread;
  if (!isRecord(thread) || thread.id !== threadId) return { ok: false, reason: "Codex answered for another thread" };
  const parent = spawnParent(thread, threadId);
  return parent.ok ? { ok: true, value: parent.value !== undefined || thread.threadSource === "subagent" } : parent;
}

export function codexHost(connect: Connect = connectDaemon): WorkerHost & { sessions: SessionReader } {
  async function connected<T>(work: (rpc: ProbeRpc) => Promise<T>, failed: (reason: string) => T, timeoutMs?: number): Promise<T> {
    const connection = await connect(timeoutMs);
    if (!connection.ok) return failed("cannot reach Codex: " + connection.reason);
    try { return await work(workerRpc(connection.value)); }
    catch (error) { return failed(error instanceof Error ? error.message : String(error)); }
    finally { connection.value.close(); }
  }
  return {
    name: "codex",
    sessions: {
      source: LOCAL_CODEX,
      read: observedAt => connected<SessionSnapshot>(
        async rpc => (await scanLoaded(rpc, LOCAL_CODEX, observedAt)).snapshot,
        reason => ({ sessions: [], coverage: [{ source: LOCAL_CODEX, state: "unavailable", reason }] }), READ_MS),
    },
    start: (request, gate) => connected<StartOutcome>(rpc => startThread(rpc, request, gate), reason => ({ kind: "not-started", reason })),
    find: (start, launcherExited) => connected<StartLookup>(rpc => findThread(rpc, start, launcherExited), reason => ({ kind: "unknown", reason })),
    list: (known: readonly KnownWorker[]) => connected<HostReading[]>(rpc => codexReadings(rpc, known), reason => known.map(({ id }) => unreadWorker(id, reason)), READ_MS),
    send: (worker, message, gate) => connected<SendOutcome>(rpc => sendToThread(rpc, worker, message, gate), reason => ({ kind: "not-delivered", reason })),
    findSend: (worker, attempt) => connected<SendLookup>(rpc => findInThread(rpc, worker, attempt), reason => ({ kind: "unknown", reason }), READ_MS),
    stop: ({ id }) => connected<Result<true>>(rpc => stopThread(rpc, threadOf(id)), reason => ({ ok: false, reason })),
    hint: watchThreads,
    endProof: (worker) => connected<string | undefined>(rpc => endProofOf(rpc, worker), () => undefined),
    openSessions: () => connected<Result<LiveSession[]>>(openThreads, reason => ({ ok: false, reason }), READ_MS),
    isHelper: (session) => connected<Result<boolean>>(rpc => isHelper(rpc, threadOf(session)), reason => ({ ok: false, reason }), READ_MS),
    lastWords: ({ id }) => connected<string | undefined>(rpc => threadWords(rpc, threadOf(id)), () => undefined),
  };
}
