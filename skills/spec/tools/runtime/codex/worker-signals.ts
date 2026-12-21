import { isRecord } from "../../core/frontmatter";
import { systemAsyncRunner } from "../../core/run";
import type { Result } from "../../core/result";
import type { Agent } from "../../sessions/agents";
import { crewId } from "../crew-host";
import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
import { localDaemon } from "./probe";
import { connectPickup } from "./pickup-native";
import type { ProbeRpc } from "./probe-rpc";
import { inspect, unverified } from "./worker-status";

export async function observeWorkers(rpc: ProbeRpc, ids: readonly string[], workers: () => WorkerHandle[]): Promise<Result<Agent[]>> {
  const rows = workers();
  const handles = ids.map(id => rows.find(h => crewId(h.session) === id));
  const verified = handles.filter(h => h !== undefined);
  if (verified.length !== ids.length) return { ok: false, reason: "unverified worker assignment" };
  const agents = await Promise.all(verified.map(async handle => {
    try { return (await inspect(rpc, handle)).agent; }
    catch (error) { return unverified(handle, error); }
  }));
  const latest = workers();
  if (verified.some(handle => !latest.some(row => sameWorker(row, handle))))
    return { ok: false, reason: "worker assignment changed during observation" };
  return { ok: true, value: agents };
}

async function connect(frame: Parameters<typeof connectPickup>[1], lost: () => void) {
  const daemon = await localDaemon(systemAsyncRunner);
  return daemon.ok ? connectPickup(daemon.value.socketPath, frame, lost) : daemon;
}

export function workerSignals(ids: readonly string[], wake: () => void, open = connect) {
  const subscribers = new Set<{ watched: Set<string>; wake(): void }>();
  function subscribe(ids: readonly string[], wake: () => void) {
    const listener = { watched: new Set(ids), wake };
    subscribers.add(listener);
    return () => { subscribers.delete(listener); };
  }
  const remove = subscribe(ids, wake);
  let stopped = false;
  let socket: ProbeRpc | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  async function listen(initial = false) {
    let disconnected = false;
    const lost = () => {
      if (stopped || disconnected) return;
      disconnected = true;
      socket = undefined;
      retry = setTimeout(() => void listen(), 1000);
    };
    const result = await open(frame => {
      if (stopped || disconnected || frame.method !== "thread/status/changed" || !isRecord(frame.params)) return;
      const id = frame.params.threadId;
      if (typeof id === "string") for (const listener of subscribers) {
        if (listener.watched.has("codex-" + id)) listener.wake();
      }
    }, lost).catch(() => undefined);
    if (!result?.ok) return lost();
    if (stopped || disconnected) return result.value.close();
    socket = result.value;
    if (!initial) for (const listener of subscribers) listener.wake();
  }
  return {
    ready: ids.length ? listen(true) : Promise.resolve(),
    current: () => socket,
    subscribe, remove,
    empty: () => !subscribers.size,
    close() {
      stopped = true;
      subscribers.clear();
      clearTimeout(retry);
      socket?.close();
    },
  };
}
