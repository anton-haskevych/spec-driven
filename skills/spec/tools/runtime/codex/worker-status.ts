import { isDeepStrictEqual } from "node:util";
import { sameSource } from "../identity";
import type { CodexFacts, Unread } from "../liveness";
import { LOCAL_CODEX } from "../sessions";
import type { HostReading, KnownWorker } from "../worker-host";
import { assignmentTurns, checkAssignment, threadOf, threadTurns, workerThread, type Turn } from "./ordinary-history";
import type { ProbeRpc } from "./probe-rpc";
import type { WorkerHistory } from "./worker-activity";
import { turnItems } from "./worker-observe";
import { captureShutdown, verifyShutdown } from "./worker-shutdown";
import type { WorkerStartRpc } from "./worker-start-native";

const SHUTDOWN_MS = 15_000;

export function reader(rpc: ProbeRpc) {
  type Request = Parameters<WorkerHistory>[0] | Parameters<WorkerStartRpc["request"]>[0];
  return ({ method, ...params }: Request, signal: AbortSignal) => {
    signal.throwIfAborted();
    return rpc.request(method, params);
  };
}

const codex = (turn: "running" | Unread): CodexFacts => ({ runtime: "codex", turn });
const reasonOf = (error: unknown): Unread => ({ unread: error instanceof Error ? error.message : "worker observation failed" });

// Every turn's history has to show that nothing it started still runs.
async function shutdown(rpc: ProbeRpc, worker: KnownWorker, thread: { id: string; cwd: string; unloaded: boolean }, turns: [Turn, ...Turn[]]) {
  const { assignment } = worker;
  const signal = AbortSignal.timeout(SHUTDOWN_MS);
  const read = reader(rpc);
  const actions: Record<string, unknown>[] = [];
  let inputs = 0;
  for (const { id } of turns) {
    const items = await turnItems(read, { threadId: thread.id, turnId: id }, signal, assignment?.firstTurn === id ? content => checkAssignment(content, assignment) : undefined);
    inputs += items.inputs;
    actions.push(...items.actions);
  }
  const { id, cwd } = thread;
  await verifyShutdown({ worker: { id, cwd, turn: turns[0].id, launchKey: assignment?.launchKey, shutdown: assignment?.shutdown }, read, signal }, actions, thread.unloaded);
  if (!isDeepStrictEqual(turns, await assignmentTurns(rpc, worker))) throw Error("worker changed during shutdown");
  return { followedUp: inputs > 1 };
}

// What its helpers look like when it hands off. An interrupted hand-off still has its whole last turn to look at.
export async function endProofOf(rpc: ProbeRpc, worker: KnownWorker): Promise<string | undefined> {
  const { assignment } = worker;
  if (!assignment) return undefined;
  const [last] = await assignmentTurns(rpc, worker);
  const { cwd, launchKey } = assignment;
  return captureShutdown({ worker: { id: threadOf(worker.id), cwd, turn: last.id, launchKey }, read: reader(rpc), signal: AbortSignal.timeout(SHUTDOWN_MS) });
}

// A daemon can unload an idle thread. Only a finished turn and its history show that a worker stopped, never the
// absence of a live process.
async function readThread(rpc: ProbeRpc, worker: KnownWorker): Promise<Omit<HostReading, "id">> {
  const { id, cwd, status, flags } = await workerThread(rpc, worker);
  const turns = await assignmentTurns(rpc, worker);
  const [last] = turns;
  if (status === "active") return { cwd, facts: codex("running"), ...(flags.length && { waitingFor: flags.join(", ") }) };
  const unloaded = status === "notLoaded";
  if (last.status === "inProgress" || (unloaded && last.unfinished)) return { cwd, facts: codex({ unread: "its last turn may still be active in another Codex client" }) };
  if (!unloaded && status !== "idle") return { cwd, facts: codex({ unread: "its thread is " + status }) };
  const lastTurn = last.id + ":" + last.status;
  try {
    const { followedUp } = await shutdown(rpc, worker, { id, cwd, unloaded }, turns);
    return { cwd, lastTurn, facts: { runtime: "codex", turn: "finished", shutdown: "verified" }, ...(followedUp && { followedUp }) };
  } catch (error) { return { cwd, lastTurn, facts: { runtime: "codex", turn: "finished", shutdown: reasonOf(error) } }; }
}

export const unreadWorker = (id: string, unread: string): HostReading => ({ id, sessionId: threadOf(id), facts: codex({ unread }) });

export async function codexReadings(rpc: ProbeRpc, known: readonly KnownWorker[]): Promise<HostReading[]> {
  // Side by side: one thread that never answers costs its own time limit, not everyone's.
  return Promise.all(known.map(async worker => {
    const { id, title, assignment } = worker;
    try {
      if (assignment && !sameSource(assignment.source, LOCAL_CODEX)) return unreadWorker(id, "it runs in another Codex home");
      return { id, sessionId: threadOf(id), title, ...await readThread(rpc, worker) };
    } catch (error) { return unreadWorker(id, reasonOf(error).unread); }
  }));
}

export async function threadWords(rpc: ProbeRpc, threadId: string): Promise<string | undefined> {
  const [last] = await threadTurns(rpc, threadId);
  return last && (await turnItems(reader(rpc), { threadId, turnId: last.id }, AbortSignal.timeout(SHUTDOWN_MS))).text;
}
