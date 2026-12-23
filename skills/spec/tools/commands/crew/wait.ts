import { systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { runWatcher } from "../../crew/watched-workers";
import { workerHosts } from "./worker-hosts";
import { join } from "node:path";
import { confirmedCoordinator, sendRecheck } from "../../crew/coordinator-process";
import { machineDirectory } from "../../crew/machine-index";
import { ownSessionId } from "../../sessions/own";
import { withProjectWait } from "../../crew/wait-project";
import { callerContext } from "../../runtime/caller-context";
import { parseArgs } from "node:util";
import { durationMs } from "../../core/duration";
import type { Result } from "../../core/result";
import { waitLoop, waitReason, type WaitRequest } from "../../crew/wait-loop";
import { systemClock, type PollClock } from "../../pr/babysit/poll";

export const CREW_WAIT_USAGE = "crew wait [<id…>] [--controller <value>] [--timeout 30m] [--interval 20s] [--remote-interval 60s]";

export type CrewWaitDeps = CrewDeps & { clock: PollClock };

const SESSION_ID = /^[0-9a-z-]+$/i;

// Ids come as argv: the Bash tool's zsh doesn't split `$ids`, which once read every worker as gone.
export async function crewWait(projectDir: string, args: readonly string[], deps: CrewWaitDeps = { ...systemCrewDeps(workerHosts), clock: systemClock }): Promise<string> {
  const request = parseWaitArgs(args);
  if (!request.ok) return request.reason;
  const { ids, controller } = request.value;
  const caller = callerContext();
  const real = deps.clock === systemClock;
  try {
    return await withProjectWait(projectDir, deps, ownSessionId(deps.env), ids,
      async watch => {
        if (watch.routine) {
          const pkg = { root: join(import.meta.dir, "../../../../.."), revision: watch.routine.revision };
          const read = async () => {
            if (real && !await confirmedCoordinator(machineDirectory(), pkg))
              throw Error("Coordinator unavailable. Run the original crew tick to recheck outstanding work.");
            return [];
          };
          return waitLoop(request.value, deps.clock, { read }, watch);
        }
        const watched = watch.watched ?? { repository: "", run: "", entries: [] };
        const codex = watched.entries.filter(({ id }) => id.startsWith("codex-")).map(({ id }) => id);
        const reason = await waitReason(request.value, deps.clock, runWatcher(deps, watched), {
          ...watch, ...(real && codex.length && { subscribe: wake => deps.hosts.codex.hint?.(codex, wake).close ?? (() => {}) }),
        });
        if (watch.grant && real && reason.kind !== "heartbeat" && reason.kind !== "unavailable")
          await sendRecheck(machineDirectory(), { grant: watch.grant, kind: reason.kind === "worker" ? "worker" : "project" });
        return reason.message;
      }, controller, caller?.waitScope);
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
