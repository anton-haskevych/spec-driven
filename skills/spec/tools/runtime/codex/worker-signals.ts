import { isRecord } from "../../core/frontmatter";
import { connectDaemon } from "./daemon";
import type { ProbeRpc } from "./probe-rpc";

const connect = (observe: Parameters<typeof connectDaemon>[1], lost: () => void) => connectDaemon(undefined, observe, lost);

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
