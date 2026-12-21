import { observedMessage } from "../../crew/worker-followup";
import { reconcileMessage } from "./worker-message-receipt";
import { isRecord } from "../../core/frontmatter";
import { launchTitle } from "../../launch/title";
import type { Agent } from "../../sessions/agents";
import { crewId } from "../crew-host";
import { sameSource } from "../identity";
import { LOCAL_CODEX } from "../sessions";
import { nativeRoot } from "./decode";
import type { ProbeRpc } from "./probe-rpc";
import { type WorkerHistory } from "./worker-activity";
import { type WorkerHandle } from "../../crew/worker-ownership";
import { bootstrapStop } from "./bootstrap-stop";
import { beforePickup } from "../../crew/pickup-evidence";
import { checkAssignment, assignmentTurns } from "./ordinary-history";
import { isDeepStrictEqual } from "node:util";
import { verifyShutdown } from "./worker-shutdown";
import { turnItems } from "./worker-observe";
import { type WorkerStartRpc } from "./worker-start-native";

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
    return { agent, unloaded: false };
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
  const { agent, unloaded, terminal, turns } = await workerStatus(rpc, handle, current);
  const version = observedMessage(handle);
  if (!terminal || !turns) return { agent };
  const signal = AbortSignal.timeout(15000);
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
  if (handle.reservation.target.kind === "babysit" && (terminal !== "completed" || !items.finalLatest || !items.text?.trim()))
    return { agent: unverified(handle, Error("worker stopped without a verified final report")), handle };
  if (turns.length === 1) agent.bootstrapStop = bootstrapStop(handle, items.inputs, actions);
  if ((turns.length > 1 || items.inputs > 1) && beforePickup(handle.reservation)) agent.startupFollowUp = true;
  return { agent, text: items.text, handle, terminal: turns[0]!.id + ":" + terminal + ":" + version };
}

export function unverified(handle: WorkerHandle, error: unknown): Agent {
  const { target, cwd } = handle.reservation;
  return { id: crewId(handle.session), cwd, sessionId: handle.session.id, kind: "background",
    name: launchTitle(target.spec, target.kind, target.id), state: "blocked", identityUnverified: true,
    waitingFor: error instanceof Error ? error.message : "worker observation failed" };
}

export async function stoppedWorkers(rpc: ProbeRpc, handles: WorkerHandle[]) {
  const ended: WorkerHandle[] = [];
  for (const handle of handles) {
    if (!sameSource(handle.session.source, LOCAL_CODEX)) continue;
    try {
      const result = await inspect(rpc, handle);
      if (result.handle) ended.push(handle);
    } catch {
      // Incomplete evidence leaves just this attempt charged.
    }
  }
  return ended;
}
