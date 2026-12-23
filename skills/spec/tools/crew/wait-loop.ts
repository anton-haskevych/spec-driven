import { systemClock, type PollClock } from "../pr/babysit/poll";
import { workerChange, type WatchedRun, type WatchedWorker } from "./watched-workers";
import type { Facts } from "./wait-state";

export interface WaitRequest {
  ids: string[];
  timeoutMs: number;
  intervalMs: number;
}

export type Subscribe = (wake: () => void) => () => void;
export type WakeReason = { kind: "worker" | "local" | "remote" | "unavailable" | "heartbeat"; message: string };
// Workers are compared this often. A worker is read again before one bad read counts.
const WORKER_POLL_MS = 2000;
const UNREAD_FOR_MS = 5000;
// Cheap: it asks the remote only when nobody did for a while.
const REMOTE_TURN_MS = 5000;

export interface Workers {
  read(): Promise<readonly WatchedWorker[]>;
  // The next read asks slow hosts again.
  renew?(): void;
}

export type Source = "worker" | "local" | "remote";
export interface Watch {
  observed?(kind: Source, ok: boolean): void;
  handled: Facts;
  watched?: WatchedRun;
  local(workers: readonly WatchedWorker[]): string | undefined;
  // Changes when a file behind `local` changed.
  stamp?(): string;
  // Throws while the remote can't be read. That wakes nobody, because nobody can do anything about it.
  remote(): string | undefined | Promise<string | undefined>;
  subscribe?: Subscribe;
  grant?: string;
  routine?: { revision: string };
}

function pendingCheck(clock: PollClock) {
  let pending = false;
  let interrupt: (() => void) | undefined;
  return {
    hint() { pending = true; interrupt?.(); },
    take() { const requested = pending; pending = false; return requested; },
    async sleep(ms: number) {
      if (pending) return;
      if (clock !== systemClock) return clock.sleep(ms);
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, ms);
        interrupt = () => { clearTimeout(timer); resolve(); };
      });
      interrupt = undefined;
    },
  };
}

interface Due { worker?: boolean; local?: boolean; remote?: boolean }

export function observations({ read }: Workers, watch?: Watch) {
  const failedAt = new Map<string, number>();
  let outage: string | undefined;
  let workers: readonly WatchedWorker[] | undefined;
  async function changedWorkers() {
    workers = undefined;
    workers = await read();
    return workerChange(watch?.handled ?? new Map(), workers).join("\n");
  }
  const sources = { worker: changedWorkers, local: () => workers && watch?.local(workers), remote: () => watch?.remote() };
  const check = async (due: Due, now: number, final: boolean): Promise<WakeReason | undefined> => {
    let warning: string | undefined;
    for (const kind of ["worker", "local", "remote"] as const) {
      if (!due[kind] || (kind === "local" && !workers)) continue;
      try {
        const message = await sources[kind]();
        watch?.observed?.(kind, true);
        if (kind === "remote") outage = undefined;
        if (message) return { kind, message };
        failedAt.delete(kind);
      } catch (error) {
        watch?.observed?.(kind, false);
        if (kind === "remote") {
          outage = error instanceof Error ? error.message : "the remote could not be read";
          continue;
        }
        const since = failedAt.get(kind) ?? now;
        failedAt.set(kind, since);
        if (final || now - since >= UNREAD_FOR_MS) warning ??= "Observation unavailable · " + (error instanceof Error ? error.message : "crew read failed");
      }
    }
    if (warning) return { kind: "unavailable", message: warning };
  };
  return { check, outage: () => outage };
}

export async function waitReason(request: WaitRequest, clock: PollClock, workers: Workers, watch?: Watch): Promise<WakeReason> {
  const { intervalMs, timeoutMs } = request;
  const check = pendingCheck(clock);
  const dispose = watch?.subscribe?.(check.hint);
  try {
    const sample = observations(workers, watch);
    const workerMs = Math.min(WORKER_POLL_MS, intervalMs);
    let worker = clock.now();
    let local = worker;
    let remote = watch ? worker : Infinity;
    let stamp = watch?.stamp?.();
    const deadline = worker + timeoutMs;
    for (;;) {
      const now = clock.now();
      const last = now >= deadline;
      const latest = watch?.stamp?.();
      const hinted = check.take();
      const renewed = hinted || last || now >= local;
      const localDue = renewed || latest !== stamp;
      const workerDue = localDue || now >= worker;
      const remoteDue = now >= remote;
      stamp = latest;
      if (renewed) workers.renew?.();
      if (now >= local) local = now + intervalMs;
      if (now >= worker) worker = now + workerMs;
      if (remoteDue) remote = now + REMOTE_TURN_MS;
      const reason = await sample.check({ worker: workerDue, local: localDue, remote: remoteDue }, now, last);
      if (reason) return reason;
      if (last) return { kind: "heartbeat", message: ["heartbeat", sample.outage()].filter(Boolean).join(" · ") };
      await check.sleep(Math.max(0, Math.min(deadline, worker, local, remote) - clock.now()));
    }
  } finally { dispose?.(); }
}

export async function waitLoop(request: WaitRequest, clock: PollClock, workers: Workers, watch?: Watch) {
  return (await waitReason(request, clock, workers, watch)).message;
}
