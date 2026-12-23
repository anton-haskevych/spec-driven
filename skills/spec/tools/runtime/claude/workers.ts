import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord, stringField } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { probeProcess, type Probe } from "../../core/pid-file";
import type { Runner } from "../../core/run";
import { readSession, type ProcessSession } from "../../sessions/live";
import { checkSessionProcesses } from "../../sessions/proc-starts";
import type { Unread } from "../liveness";
import type { HostSnapshot } from "../worker-host";
import { snapshotOf, type ClaudeJob, type ClaudeProcess } from "./snapshot";

const JOB_ID = /^[0-9a-f]{8}$/;
const SETTLED = ["done", "stopped", "failed"];

// Processes first. A worker that resumes in between then shows as a job that changed moments ago.
export function readClaudeWorkers(home: string, runner: Runner, now: Date, probe?: Probe): HostSnapshot {
  const processes = listed(join(home, "sessions"), dir => readProcesses(dir, runner, probe));
  const jobs = listed(join(home, "jobs"), readJobs);
  const incomplete = [jobs, processes].find(({ unread, absent }) => unread && !absent)?.unread;
  return snapshotOf({
    processes: processes.rows ?? [], jobs: new Map(jobs.rows),
    ...(processes.unread && { processesUnread: processes.unread }), ...(jobs.unread && { jobsUnread: jobs.unread }),
    ...(incomplete && { incomplete }),
  }, now);
}

interface Listed<Row> { rows?: Row[]; unread?: string; absent?: true }

function listed<Row>(dir: string, read: (dir: string) => Listed<Row>): Listed<Row> {
  try { return existsSync(dir) ? read(dir) : { unread: "no " + dir, absent: true }; }
  catch { return { unread: "cannot read " + dir }; }
}

function readProcesses(dir: string, runner: Runner, probe?: Probe): Listed<ClaudeProcess> {
  const sessions: ProcessSession[] = [];
  let unread: string | undefined;
  for (const name of readdirSync(dir).filter(file => file.endsWith(".json")).sort()) {
    const session = readable(() => readSession(join(dir, name)), "unreadable" as const);
    if (session === "unreadable") {
      // Session files are named by pid, so a damaged one says nothing once that process is gone.
      if (!departed(name, probe)) unread ??= "cannot read " + join(dir, name);
    } else if (session) sessions.push(session);
  }
  const checked = checkSessionProcesses(runner, undefined, probe)(sessions);
  if (!checked.ok) return { unread: "cannot check processes: " + checked.reason };
  const rows = checked.value.map(({ session, verdict }): ClaudeProcess => {
    const { sessionId, jobId, parkedJobId, status, waitingFor, name, cwd } = session;
    return { sessionId, cwd, state: verdict === "live" && status === "idle" ? "idle" : verdict, ...(name && { name }), ...(jobId && { jobId }), ...(parkedJobId && { parkedJobId }), ...(waitingFor && { waitingFor }) };
  });
  return { rows, unread };
}

function departed(name: string, probe?: Probe): boolean {
  const pid = /^([1-9]\d{0,9})\.json$/.exec(name)?.[1];
  return !!pid && probeProcess(Number(pid), probe) === "gone";
}

function readJobs(dir: string): Listed<[string, ClaudeJob | Unread]> {
  const rows: [string, ClaudeJob | Unread][] = [];
  let unread: string | undefined;
  for (const id of readdirSync(dir).sort()) {
    const folder = join(dir, id);
    const file = join(folder, "state.json");
    const job = readable(() => readJob(id, folder, file), "damaged" as const);
    if (!job) continue;
    if (job !== "damaged") rows.push([id, job]);
    else if (JOB_ID.test(id)) rows.push([id, { unread: "cannot read " + file }]);
    else unread ??= "cannot read " + file;
  }
  return { rows, unread };
}

function readJob(id: string, folder: string, file: string): ClaudeJob | "damaged" | undefined {
  const entry = lstatSync(folder, { throwIfNoEntry: false });
  if (!entry || entry.isFile()) return;
  if (!existsSync(file)) return !JOB_ID.test(id) || readdirSync(folder).every(name => name === "tmp") ? undefined : "damaged";
  const data = parseJson(readFileSync(file, "utf8"));
  if (!isRecord(data) || !JOB_ID.test(id)) return "damaged";
  const sessionId = stringField(data, "sessionId");
  const state = stringField(data, "state");
  if (!sessionId?.startsWith(id + "-") || !state) return "damaged";
  const [updatedAt, name, cwd, createdAt] = ["updatedAt", "name", "cwd", "createdAt"].map(field => stringField(data, field));
  return { sessionId, settled: SETTLED.includes(state), ...(state === "blocked" && { asking: true }), ...(workInFlight(data.inFlight, state) && { inFlight: true }), ...(updatedAt && { updatedAt }), ...(name && { name }), ...(cwd && { cwd }), ...(createdAt && { createdAt }) };
}

// Open for as long as the published page is, and it never starts a turn by itself.
const WATCH = "artifact_watch";

// Anything this reader does not know counts as work. Older versions wrote no list for a finished job.
function workInFlight(work: unknown, state: string): boolean {
  if (work === undefined && SETTLED.includes(state)) return false;
  if (!isRecord(work) || work.queued !== 0 || work.drainableMonitors !== 0 || !Array.isArray(work.kinds)) return true;
  return work.kinds.length ? work.kinds.some(kind => kind !== WATCH) : work.tasks !== 0;
}

function readable<T, F>(read: () => T, failed: F): T | F {
  try { return read(); } catch { return failed; }
}
