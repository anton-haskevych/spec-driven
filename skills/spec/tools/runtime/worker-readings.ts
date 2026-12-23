import type { WorkerHandle } from "../crew/worker-ownership";
import type { CodexFacts, Unread } from "./liveness";

// What each host's own files and services say. Judging it is livenessOf's work.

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
}

export interface ClaudeWorkers {
  jobs: ReadonlyMap<string, ClaudeJob | Unread>;
  processes: readonly ClaudeProcess[];
  // Set when something is missing from a list and nobody can say whose it is.
  jobsUnread?: string;
  processesUnread?: string;
}

// Without a handle only the thread itself can answer: its reservation is gone.
export interface CodexRef {
  thread: string;
  title: string;
  handle?: WorkerHandle;
}

export interface WorkerReaders {
  claude(): ClaudeWorkers;
  // One answer per ref, in the same order. A failed read is an answer too.
  codex(refs: readonly CodexRef[]): Promise<CodexFacts[]>;
}
