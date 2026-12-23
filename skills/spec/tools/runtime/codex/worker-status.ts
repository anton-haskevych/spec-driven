import { observedMessage } from "../../crew/worker-followup";
import { reconcileMessage } from "./worker-message-receipt";
import { isRecord } from "../../core/frontmatter";
import { launchTitle, parseLaunchTitle } from "../../launch/title";
import type { Agent } from "../crew-host";
import { crewId } from "../crew-host";
import { sameSource } from "../identity";
import { LOCAL_CODEX } from "../sessions";
import { nativeRoot } from "./decode";
import type { ProbeRpc } from "./probe-rpc";
import { turnActions, type WorkerHistory } from "./worker-activity";
import { type WorkerHandle } from "../../crew/worker-ownership";
import { beforePickup } from "../../crew/pickup-evidence";
import { checkAssignment, assignmentTurns, threadTurns } from "./ordinary-history";
import { isDeepStrictEqual } from "node:util";
import { verifyShutdown } from "./worker-shutdown";
import { turnItems } from "./worker-observe";
import { type WorkerStartRpc } from "./worker-start-native";
import type { CodexFacts, Unread } from "../liveness";
import type { HostReading, KnownWorker } from "../worker-host";

const SHUTDOWN_MS = 15_000;

export function reader(rpc: ProbeRpc) {
  type Request = Parameters<WorkerHistory>[0] | Parameters<WorkerStartRpc["request"]>[0];
  return ({ method, ...params }: Request, signal: AbortSignal) => {
    signal.throwIfAborted();
    return rpc.request(method, params);
  };
}

// A daemon can unload an idle thread. Only a matching terminal turn and its
// history establish completion, never the absence of a live process.
export async function workerStatus(rpc: ProbeRpc, handle: WorkerHandle, current?: () => boolean) {
  const { session, reservation: { target, cwd } } = handle;
  const { id: threadId } = session;
  const name = launchTitle(target.spec, target.kind, target.id);
  const agent: Agent = { name, cwd, id: crewId(session), kind: "background", sessionId: threadId, state: "working" };
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  if (!read.ok) throw Error(read.reason);
  const thread = isRecord(read.value) && read.value.thread;
  if (!isRecord(thread) || !nativeRoot(thread) || thread.id !== threadId || thread.name !== name || thread.cwd !== cwd
    || !isRecord(thread.status)) throw Error("Crew worker identity changed. Preserve its reservation.");
  const turns = await assignmentTurns(rpc, handle);
  if (observedMessage(handle) === null) {
    if (!current) throw Error("Delivery unconfirmed. Preserve this worker.");
    await reconcileMessage(rpc, handle, turns, current);
  }
  const state = turns[0]!.status;
  if (thread.status.type === "notLoaded" && turns[0]!.unfinished)
    throw Error("Worker may still be active in another Codex client. Verify its turn there.");
  if (state === "inProgress" && thread.status.type === "active") {
    const flags = thread.status.activeFlags;
    if (Array.isArray(flags) && flags.length) {
      agent.state = "blocked";
      agent.waitingFor = flags.join(", ");
    }
    return { agent, active: true, unloaded: false };
  }
  const failed = state === "failed" || state === "interrupted";
  if ((!failed && state !== "completed") || !["idle", "notLoaded"].includes(String(thread.status.type))) {
    agent.state = "blocked";
    agent.waitingFor = "verify the original worker turn";
    return { agent, unloaded: false };
  }
  agent.state = failed ? "failed" : "done";
  return { agent, terminal: state, turns, unloaded: thread.status.type === "notLoaded" };
}

export async function inspect(rpc: ProbeRpc, handle: WorkerHandle, current?: () => boolean) {
  return shutdownOf(rpc, handle, await workerStatus(rpc, handle, current));
}

async function shutdownOf(rpc: ProbeRpc, handle: WorkerHandle, { agent, unloaded, terminal, turns }: Awaited<ReturnType<typeof workerStatus>>) {
  const version = observedMessage(handle);
  if (!terminal || !turns) return { agent };
  const signal = AbortSignal.timeout(SHUTDOWN_MS);
  const read = reader(rpc);
  const actions: Record<string, unknown>[] = [];
  let items: Awaited<ReturnType<typeof turnItems>> | undefined;
  for (const { id } of turns) {
    const current = { ...handle, turn: id };
    const history = await turnItems({ handle: current, reads: { handle: current, read }, signal },
      id === handle.turn ? content => checkAssignment(content, handle) : "continuation");
    items ??= history;
    actions.push(...history.actions);
  }
  if (!items) throw Error("worker history missing");
  await verifyShutdown({ handle: { ...handle, turn: turns[0]!.id }, read, signal }, actions, unloaded);
  if (!isDeepStrictEqual(turns, await assignmentTurns(rpc, handle)) || version === null || observedMessage(handle) !== version) throw Error("worker changed during shutdown");
  // It stopped for good either way. The missing report only concerns whoever reads what it did.
  const ending = turns[0]!.id + ":" + terminal + ":" + version;
  if (handle.reservation.target.kind === "babysit" && (terminal !== "completed" || !items.finalLatest || !items.text?.trim()))
    return { agent: unverified(handle, Error("worker stopped without a verified final report")), handle, terminal: ending };
  if ((turns.length > 1 || items.inputs > 1) && beforePickup(handle.reservation)) agent.startupFollowUp = true;
  return { agent, text: items.text, handle, terminal: ending };
}

export function unverified(handle: WorkerHandle, error: unknown): Agent {
  const { target, cwd } = handle.reservation;
  return { id: crewId(handle.session), cwd, sessionId: handle.session.id, kind: "background",
    name: launchTitle(target.spec, target.kind, target.id), state: "blocked", identityUnverified: true,
    waitingFor: error instanceof Error ? error.message : "worker observation failed" };
}

const codex = (turn: "running" | Unread): CodexFacts => ({ runtime: "codex", turn });
const reasonOf = (error: unknown): Unread => ({ unread: error instanceof Error ? error.message : "worker observation failed" });

async function finished(verify: () => Promise<unknown>): Promise<CodexFacts> {
  try {
    await verify();
    return { runtime: "codex", turn: "finished", shutdown: "verified" };
  } catch (error) { return { runtime: "codex", turn: "finished", shutdown: reasonOf(error) }; }
}

type Read = Pick<HostReading, "facts" | "waitingFor" | "followedUp">;

async function assignedReading(rpc: ProbeRpc, handle: WorkerHandle): Promise<Read> {
  const status = await workerStatus(rpc, handle);
  const { waitingFor } = status.agent;
  if (status.active) return { facts: codex("running"), ...(waitingFor && { waitingFor }) };
  if (!status.terminal) return { facts: codex({ unread: waitingFor ?? "worker turn unverified" }) };
  const read: Pick<HostReading, "followedUp"> = {};
  const facts = await finished(async () => { read.followedUp = (await shutdownOf(rpc, handle, status)).agent.startupFollowUp; });
  return { facts, ...read };
}

// The reservation is gone, so the thread has to prove by itself that it is this launch and that it stopped.
async function threadFacts(rpc: ProbeRpc, { id: worker, title }: KnownWorker): Promise<CodexFacts> {
  const id = threadOf(worker);
  const read = await rpc.request("thread/read", { threadId: id, includeTurns: false });
  if (!read.ok) return codex({ unread: read.reason });
  const thread = isRecord(read.value) && read.value.thread;
  const target = parseLaunchTitle(title);
  if (!isRecord(thread) || !nativeRoot(thread) || thread.id !== id || thread.name !== title || typeof thread.cwd !== "string"
    || !isRecord(thread.status) || !target) return codex({ unread: "the thread no longer matches this launch" });
  const turns = await threadTurns(rpc, id);
  const [last] = turns;
  if (!last) return codex({ unread: "the thread has no turn" });
  if (thread.status.type === "active") return codex("running");
  const unloaded = thread.status.type === "notLoaded";
  if (last.status === "inProgress" || (unloaded && last.unfinished)) return codex({ unread: "its last turn may still be active in another Codex client" });
  const { cwd } = thread;
  return finished(async () => {
    const signal = AbortSignal.timeout(SHUTDOWN_MS);
    const history = reader(rpc);
    const actions = await turnActions(history, id, turns.map(turn => turn.id), signal, "shutdown");
    if (!actions) throw Error("worker history missing");
    const handle = { session: { id, source: LOCAL_CODEX }, turn: last.id,
      reservation: { cwd, target: { kind: target.sub === "babysit" ? "babysit" as const : "execute" as const, spec: target.spec, id: target.phase ?? target.group ?? "" } } };
    await verifyShutdown({ handle, read: history, signal }, actions, unloaded);
    if (!isDeepStrictEqual(turns, await threadTurns(rpc, id))) throw Error("worker changed during shutdown");
  });
}

const threadOf = (worker: string) => worker.replace(/^codex-/, "");

export const unreadWorker = (id: string, unread: string): HostReading => ({ id, sessionId: threadOf(id), facts: codex({ unread }) });

export async function codexReadings(rpc: ProbeRpc, known: readonly KnownWorker[]): Promise<HostReading[]> {
  // Side by side: one thread that never answers costs its own time limit, not everyone's.
  return Promise.all(known.map(async worker => {
    const { id, title, handle } = worker;
    try {
      if (handle && !sameSource(handle.session.source, LOCAL_CODEX)) return unreadWorker(id, "it runs in another Codex home");
      const read = handle ? await assignedReading(rpc, handle) : { facts: await threadFacts(rpc, worker) };
      return { id, sessionId: threadOf(id), title, ...(handle && { cwd: handle.reservation.cwd }), ...read };
    } catch (error) { return unreadWorker(id, reasonOf(error).unread); }
  }));
}
