import { AsyncLocalStorage } from "node:async_hooks";
import type { Result } from "../core/result";

interface Writer {
  file: string;
  verify(): Result<true>;
  overlap?: { scope: string };
  suspend<T>(observe: () => Promise<T>): Promise<T>;
}

export const enclosingWriter = new AsyncLocalStorage<Writer>();
export function betweenWrites<T>(observe: () => Promise<T>): Promise<T> {
  const writer = enclosingWriter.getStore();
  return writer ? writer.suspend(observe) : observe();
}

const busy = new WeakSet<object>();
export function contention(reason: string) {
  const result = { ok: false, reason } as const;
  busy.add(result);
  return result;
}

export function contended(result: Result<unknown>) {
  return busy.has(result);
}

// The tag belongs to admission only. A callback may itself report contention
// after a remote effect, which must never cause the caller to run it again.
export function entered<T>(result: Result<T>): Result<T> {
  return !result.ok && contended(result) ? { ok: false, reason: result.reason } : result;
}

export async function awaitAdmission<T>(operation: string, attempt: () => Promise<Result<T>>,
  wait: (delay: number) => Promise<void> = delay => Bun.sleep(delay), timeout = 1500) {
  const deadline = Date.now() + timeout;
  for (let delay = 8; ; delay = Math.min(120, delay * 2)) {
    const result = await attempt();
    if (result.ok || !contended(result)) return result;
    if (Date.now() >= deadline) return { ok: false, reason: operation + ": " + result.reason } as const;
    await wait(delay + Math.floor(Math.random() * delay));
  }
}

export const yieldWriter = (delay: number) => outsideWrites(() => Bun.sleep(delay));

// A slow read that changes nothing, such as a fetch. Others may write meanwhile, so decide after it, never before.
export function outsideWrites<T>(observe: () => Promise<T>): Promise<T> {
  const writer = enclosingWriter.getStore();
  // A scoped preparation has its own crash-recovery identity and does not
  // exclude other launch transactions. Never replace that marker.
  if (writer?.overlap?.scope.startsWith("prepare:")) return observe();
  return betweenWrites(observe);
}
