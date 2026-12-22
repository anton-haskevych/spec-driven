import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Runner } from "../../core/run";
import type { Result } from "../../core/result";
import type { Agent } from "../../sessions/agents";
import { ordinaryRoster } from "../../sessions/capacity-roster";
import { loadSessionProcesses } from "../../sessions/live";
import { verifySessionProcesses } from "../../sessions/proc-starts";

const missing = { ok: false, reason: "Cannot verify Claude job inventory or participating home. Preserve assignments." } as const;

function directory(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isDirectory() || realpathSync.native(path) !== path) throw Error("unsafe job directory");
  return true;
}

function background(root: string): Result<Agent[]> {
  if (!directory(root)) return { ok: true, value: [] };
  const jobs = [];
  for (const id of readdirSync(root).sort()) {
    const dir = join(root, id);
    if (lstatSync(dir).isFile()) continue;
    if (!directory(dir)) return missing;
    const file = join(dir, "state.json");
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat && readdirSync(dir).every(name => name === "tmp")) continue;
    if (!stat?.isFile() || !/^[0-9a-f]{8}$/.test(id)) return missing;
    const { sessionId, name, cwd, state, inFlight, updatedAt } = JSON.parse(readFileSync(file, "utf8"));
    if (typeof sessionId !== "string" || !sessionId.startsWith(id + "-")
      || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(sessionId)) return missing;
    jobs.push({ id, sessionId, name, cwd, state, inFlight, updatedAt, kind: "background" });
  }
  return ordinaryRoster(JSON.stringify(jobs));
}

export function jobInventory(home: string, bound: string | undefined, runner: Runner): Result<Agent[]> {
  try {
    if (!bound && !directory(home)) return { ok: true, value: [] };
    if (home !== bound || !directory(home)) return missing;
    const root = join(home, "jobs");
    const jobs = background(root);
    if (!jobs.ok) return jobs;
    const live = directory(join(home, "sessions"))
      ? loadSessionProcesses(home, verifySessionProcesses(runner), () => new Map()) : undefined;
    if (live && !live.ok) return missing;
    const rows = structuredClone(jobs.value);
    for (const session of live?.value ?? []) {
      if (session.parkedJobId) continue;
      const job = rows.find(a => a.sessionId === session.sessionId);
      if (job) {
        if (session.cwd !== job.cwd) return missing;
        // A finished job keeps its process open and idle. Only one that is still busy overrides the job's own state.
        if (session.status !== "idle") job.state = "working";
        continue;
      }
      rows.push({ sessionId: session.sessionId, name: session.name, cwd: session.cwd, kind: "interactive",
        ...(session.kind === "interactive" && { status: session.status }) });
    }
    return isDeepStrictEqual(jobs, background(root)) ? { ok: true, value: rows } : missing;
  } catch { return missing; }
}
