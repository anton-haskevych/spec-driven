import { workerChange } from "./roster";
import type { Result } from "../core/result";
import type { PollClock } from "../pr/babysit/poll";
import type { Agent } from "../sessions/agents";
import type { Facts } from "./wait-state";

export interface WaitRequest {
  ids: string[];
  timeoutMs: number;
  intervalMs: number;
  remoteMs: number;
}

export interface Watch {
  handled: Facts;
  local(agents: Agent[]): string | undefined;
  reviews?(): string | undefined;
  remote(): string | undefined;
}

export async function waitLoop(request: WaitRequest, clock: PollClock, roster: () => Promise<Result<Agent[]>>, watch?: Watch) {
  const { ids, intervalMs, remoteMs, timeoutMs } = request;
  const deadline = clock.now() + timeoutMs;
  let local = clock.now();
  let remote = watch ? local : Infinity;
  let failed: string | undefined;
  const handled = watch?.handled ?? new Map();
  for (;;) {
    const now = clock.now();
    try {
      if (now >= local || now >= deadline) {
        local = now + intervalMs;
        const sample = await roster();
        if (!sample.ok) throw Error(sample.reason);
        const unavailable = sample.value.filter(a => a.id && ids.includes(a.id) && (a.identityUnverified || !a.state || a.state === "unknown"));
        const lines = workerChange(handled, sample.value, ids.filter(id => !unavailable.some(a => a.id === id)));
        if (lines.length) return lines.join("\n");
        if (unavailable[0]) throw Error(unavailable[0].waitingFor ?? "unverified worker " + unavailable[0].id);
        const reason = watch?.local(sample.value);
        if (reason) return reason;
      }
      if (watch && now >= remote) {
        const reason = watch.remote() ?? watch.reviews?.();
        if (reason) return reason;
        remote = now + remoteMs;
      }
      failed = undefined;
    } catch (error) {
      const reason = "Observation unavailable · " + (error instanceof Error ? error.message : "crew read failed");
      if (failed || clock.now() >= deadline) return reason;
      failed = reason;
      local = clock.now() + intervalMs;
      if (watch) remote = local;
    }
    if (clock.now() >= deadline) return failed ?? "heartbeat";
    await clock.sleep(Math.max(0, Math.min(deadline, local, remote) - clock.now()));
  }
}
