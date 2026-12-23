import { workerChange } from "./roster";
import type { Result } from "../core/result";
import { systemClock, type PollClock } from "../pr/babysit/poll";
import type { Agent } from "../sessions/agents";
import type { Facts } from "./wait-state";

export interface WaitRequest {
  ids: string[];
  timeoutMs: number;
  intervalMs: number;
  remoteMs: number;
}

export type Subscribe = (wake: () => void) => () => void;
export type WakeReason = { kind: "worker" | "local" | "remote" | "reviews" | "unavailable" | "heartbeat"; message: string };
type Roster = () => Promise<Result<Agent[]>>;

export type Source = "worker" | "local" | "remote" | "reviews";
export interface Watch {
  observed?(kind: Source, ok: boolean): void;
  handled: Facts;
  local(agents: Agent[]): string | undefined;
  reviews?(): string | undefined | Promise<string | undefined>;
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

export function observations(ids: string[], roster: Roster, watch?: Watch) {
  const failed = new Map<string, string>();
  let agents: Agent[] | undefined;
  async function workers() {
    agents = undefined;
    const sample = await roster();
    if (!sample.ok) throw Error(sample.reason);
    agents = sample.value;
    const unknown = agents.filter(a => a.id && ids.includes(a.id) && (a.identityUnverified || !a.state || a.state === "unknown"));
    const lines = workerChange(watch?.handled ?? new Map(), agents, ids.filter(id => !unknown.some(a => a.id === id)));
    if (lines.length) return lines.join("\n");
    if (unknown[0]) throw Error(unknown[0].waitingFor ?? "unverified worker " + unknown[0].id);
  }
  const sources = { worker: workers, local: () => agents && watch?.local(agents), remote: () => watch?.remote(), reviews: () => watch?.reviews?.() };
  return async (local: boolean, remote: boolean, final: boolean): Promise<WakeReason | undefined> => {
    let warning: string | undefined;
    for (const kind of ["worker", "local", "remote", "reviews"] as const) {
      if (!(kind === "worker" || kind === "local" ? local : remote)) continue;
      try {
        if (kind === "local" && !agents) continue;
        const message = await sources[kind]();
        watch?.observed?.(kind, true);
        if (message) return { kind, message };
        failed.delete(kind);
      } catch (error) {
        watch?.observed?.(kind, false);
        const reason = "Observation unavailable · " + (error instanceof Error ? error.message : "crew read failed");
        if (failed.has(kind)) warning ??= reason;
        failed.set(kind, reason);
      }
    }
    if (final) warning ??= failed.values().next().value;
    if (warning) return { kind: "unavailable", message: warning };
  };
}

export async function waitReason(request: WaitRequest, clock: PollClock, roster: Roster, watch?: Watch): Promise<WakeReason> {
  const { ids, intervalMs, remoteMs, timeoutMs } = request;
  const check = pendingCheck(clock);
  const dispose = watch?.subscribe?.(check.hint);
  try {
    const sample = observations(ids, roster, watch);
    let local = clock.now();
    let remote = watch ? local : Infinity;
    const deadline = local + timeoutMs;
    for (;;) {
      const now = clock.now();
      const localDue = check.take() || now >= local || now >= deadline;
      const remoteDue = now >= remote;
      if (now >= local) local = now + intervalMs;
      if (remoteDue) remote = now + remoteMs;
      const reason = await sample(localDue, remoteDue, now >= deadline);
      if (reason) return reason;
      if (now >= deadline) return { kind: "heartbeat", message: "heartbeat" };
      await check.sleep(Math.max(0, Math.min(deadline, local, remote) - clock.now()));
    }
  } finally { dispose?.(); }
}

export async function waitLoop(request: WaitRequest, clock: PollClock, roster: Roster, watch?: Watch) {
  return (await waitReason(request, clock, roster, watch)).message;
}
