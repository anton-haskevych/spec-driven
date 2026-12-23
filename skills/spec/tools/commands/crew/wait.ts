import { join } from "node:path";
import { confirmedCoordinator, sendRecheck } from "../../crew/coordinator-process";
import { machineDirectory } from "../../crew/machine-index";
import { defaultClaudeHome } from "../../sessions/live";
import { jobSignals } from "../../runtime/claude/job-signals";
import type { Env } from "../../core/env";
import { ownSessionId } from "../../sessions/own";
import { withProjectWait } from "../../crew/wait-project";
import { crewHost } from "../../runtime/crew-host";
import { parseArgs } from "node:util";
import { durationMs } from "../../core/duration";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../../core/run";
import { waitLoop, waitReason, type WaitRequest } from "../../crew/wait-loop";
import { ordinaryRoster } from "../../sessions/capacity-roster";
import { systemClock, type PollClock } from "../../pr/babysit/poll";
import { loadAgents, type Agent } from "../../sessions/agents";

export const CREW_WAIT_USAGE = "crew wait [<id…>] [--controller <value>] [--timeout 30m] [--interval 20s] [--remote-interval 60s]";

export interface CrewWaitDeps {
  env?: Env;
  runner: Runner;
  asyncRunner?: AsyncRunner;
  clock: PollClock;
}

const SESSION_ID = /^[0-9a-z-]+$/i;

// Ids come as argv: the Bash tool's zsh doesn't split `$ids`, which once read every worker as gone.
export async function crewWait(projectDir: string, args: readonly string[], deps: CrewWaitDeps = { runner: systemRunner, asyncRunner: systemAsyncRunner, clock: systemClock, env: process.env }): Promise<string> {
  const request = parseWaitArgs(args);
  if (!request.ok) return request.reason;
  if (!request.value.ids.length && !deps.env) return `usage: ${CREW_WAIT_USAGE}`;
  const host = crewHost();
  let first = true;
  const roster = async () => {
    if (!request.value.ids.length) return { ok: true as const, value: [] };
    if (!host) return loadAgents(deps.runner, ordinaryRoster);
    if (host.observeForWait) return host.observeForWait(request.value.ids);
    if (host.observe) return host.observe(request.value.ids);
    if (!first) await host.refresh();
    first = false;
    return host.agents();
  };
  if (!deps.env) return waitLoop(request.value, deps.clock, roster);
  try {
    return await withProjectWait(projectDir, deps, ownSessionId(deps.env), request.value.ids,
      async watch => {
        if (watch.routine) {
          const pkg = { root: join(import.meta.dir, "../../../../.."), revision: watch.routine.revision };
          const check = async (): Promise<Result<Agent[]>> => deps.clock !== systemClock || await confirmedCoordinator(machineDirectory(), pkg)
            ? { ok: true, value: [] } : { ok: false, reason: "Coordinator unavailable. Run the original crew tick to recheck outstanding work." };
          return waitLoop({ ...request.value, ids: [] }, deps.clock, check, watch);
        }
        const reason = await waitReason(request.value, deps.clock, roster, deps.clock !== systemClock ? watch : {
          ...watch,
          subscribe(wake) {
            const local = watch.subscribe?.(wake);
            const workers = host ? host.subscribe?.(request.value.ids, wake)
              : jobSignals(defaultClaudeHome(deps.env), request.value.ids, wake);
            return () => { local?.(); workers?.(); };
          },
        });
        if (watch.grant && deps.clock === systemClock && reason.kind !== "heartbeat" && reason.kind !== "unavailable")
          await sendRecheck(machineDirectory(), { grant: watch.grant, kind: reason.kind === "worker" ? "worker" : "project" });
        return reason.message;
      }, request.value.controller, host?.waitScope);
  } catch (error) {
    return "Observation unavailable · " + (error instanceof Error ? error.message : "crew state");
  }
}

function parseWaitArgs(args: readonly string[]): Result<WaitRequest & { controller?: string }> {
  const usage = { ok: false as const, reason: `usage: ${CREW_WAIT_USAGE}` };
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], options: { controller: { type: "string" }, timeout: { type: "string" }, interval: { type: "string" }, "remote-interval": { type: "string" } }, allowPositionals: true, strict: true });
  } catch {
    return usage;
  }
  const ids = parsed.positionals;
  if (ids.length === 0 && !parsed.values.controller) return usage;
  const bad = ids.find((id) => !SESSION_ID.test(id));
  if (bad !== undefined) return { ok: false, reason: `crew wait: not a session id: ${bad}` };
  const timeoutMs = durationMs(parsed.values.timeout ?? "30m");
  const intervalMs = durationMs(parsed.values.interval ?? "20s");
  const remoteMs = durationMs(parsed.values["remote-interval"] ?? "60s");
  if (!remoteMs || !Number.isSafeInteger(remoteMs)) return { ok: false, reason: "crew wait: invalid remote interval" };
  if (timeoutMs === undefined || intervalMs === undefined || !Number.isSafeInteger(timeoutMs) || !Number.isSafeInteger(intervalMs) || intervalMs === 0) return { ok: false, reason: "crew wait: --timeout and --interval take a duration like 30m, 20s or 1h" };
  return { ok: true, value: { controller: parsed.values.controller, ids: [...new Set(ids)], timeoutMs, intervalMs, remoteMs } };
}
