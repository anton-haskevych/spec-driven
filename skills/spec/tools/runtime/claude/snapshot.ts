import { momentsAgo, type ClaudeFacts, type JobFact, type ProcessFact, type Unread } from "../liveness";
import type { HostReading, HostSnapshot } from "../worker-host";

export interface ClaudeJob {
  sessionId: string;
  settled: boolean;
  asking?: boolean;
  // Something is still running or queued that can start another turn.
  inFlight?: boolean;
  updatedAt?: string;
  name?: string;
  cwd?: string;
  createdAt?: string;
}

export interface ClaudeProcess {
  sessionId: string;
  jobId?: string;
  // The conversation went on as this job, so this process no longer speaks for it.
  parkedJobId?: string;
  state: "live" | "idle" | "gone" | "reused" | Unread;
  // It shows a dialog that only a person can answer. The job file still says "working" then.
  waitingFor?: string;
  name?: string;
  cwd?: string;
}

export interface ClaudeFiles {
  jobs: ReadonlyMap<string, ClaudeJob | Unread>;
  processes: readonly ClaudeProcess[];
  // Set when something is missing from a list and nobody can say whose it is.
  jobsUnread?: string;
  processesUnread?: string;
  // Why one of the lists is damaged. A folder that was never created hides nothing.
  incomplete?: string;
}

// A background job's id is the first part of its session id, and its process names it as well.
const shortId = (id: string) => id.split("-")[0] ?? id;

const belongsTo = (id: string, process: ClaudeProcess) => process.jobId === id || shortId(process.sessionId) === id;

function processFact({ processesUnread }: ClaudeFiles, own: readonly ClaudeProcess[]): ProcessFact {
  const states = own.map(process => process.state);
  if (states.includes("live")) return "live";
  const unread = states.find(state => typeof state === "object");
  if (unread) return unread;
  if (processesUnread) return { unread: processesUnread };
  // Only a complete list can tell that an idle worker has ended.
  return states.includes("idle") ? "idle" : states[0] ?? "none";
}

function jobFact(job: ClaudeJob | Unread | undefined, unread: string | undefined): JobFact {
  if (!job) return unread ? { unread } : "none";
  if ("unread" in job) return job;
  return job.settled ? "settled" : job.asking ? "asking" : "open";
}

// Which process belongs to which job is settled here, so nobody else needs to know Claude's files.
export function snapshotOf(files: ClaudeFiles, now: Date): HostSnapshot {
  const { jobs, processes, jobsUnread, incomplete } = files;
  const read = (worker: string, parkedAs?: string): HostReading => {
    const id = shortId(parkedAs ?? worker);
    const own = processes.filter(process => belongsTo(id, process));
    const speaking = own.filter(process => !process.parkedJobId);
    const process = processFact(files, speaking);
    const parked = own.find(entry => entry.parkedJobId)?.parkedJobId;
    // The conversation went on as that job, so the job answers for it.
    if (process !== "live" && process !== "idle" && parked && !parkedAs) return { ...read(worker, parked), id: shortId(worker) };
    const found = jobs.get(id);
    const job = found && "sessionId" in found ? found : undefined;
    const changed = !!job && !job.settled && momentsAgo(job.updatedAt, now);
    const facts: ClaudeFacts = { runtime: "claude", job: jobFact(found, jobsUnread), process, justSent: changed, ...(job?.inFlight && { inFlight: true }) };
    const waitingFor = speaking.find(({ state, waitingFor }) => state === "live" && waitingFor)?.waitingFor;
    const tab = job ? undefined : speaking[0];
    const byPerson = !!tab && !tab.jobId;
    const stopped = process === "idle" && (job ? !job.inFlight && (job.asking || job.settled || !changed) : byPerson);
    const { sessionId, cwd, name: title } = job ?? tab ?? {};
    return { id, facts, ...(sessionId && { sessionId }), ...(cwd && { cwd }), ...(title && { title }),
      ...(byPerson && { tab: true as const }), ...(job?.createdAt && { createdAt: job.createdAt }), ...(job?.updatedAt && { changedAt: job.updatedAt }),
      ...(waitingFor && { waitingFor }), ...(stopped && { turnEnded: true as const }) };
  };
  const tabs = processes.filter(({ parkedJobId, jobId, sessionId }) => !parkedJobId && !jobs.has(jobId ?? shortId(sessionId)));
  const ids = new Set([...jobs.keys(), ...tabs.map(({ jobId, sessionId }) => jobId ?? shortId(sessionId))]);
  return { of: id => read(id), listed: [...ids].map(id => read(id)), ...(incomplete && { incomplete }) };
}
