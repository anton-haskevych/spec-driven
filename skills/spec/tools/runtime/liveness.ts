// The one answer to "is this worker still running?". Readers bring facts, and nothing else decides.

// "unread" is a fact of its own: a read that failed is never the same as finding nothing.
export interface Unread { unread: string }

export type JobFact = "settled" | "open" | "none" | Unread;
export type ProcessFact = "live" | "gone" | "reused" | "none" | Unread;

export type ClaudeFacts = {
  runtime: "claude";
  job: JobFact;
  process: ProcessFact;
  // Sent or changed moments ago: its job file can appear before its process record.
  justSent: boolean;
};

export type CodexFacts =
  | { runtime: "codex"; turn: "running" | Unread }
  | { runtime: "codex"; turn: "finished"; shutdown: "verified" | Unread };

export type WorkerFacts = ClaudeFacts | CodexFacts | { runtime: "not-started" } | { runtime: "other-machine" };

export type EndProof = "job-settled" | "process-gone" | "pid-reused" | "turn-finished" | "not-running";

export type Liveness =
  | { kind: "running" }
  | { kind: "ended"; proof: EndProof }
  | { kind: "unknown"; reason: string };

const running: Liveness = { kind: "running" };
const ended = (proof: EndProof): Liveness => ({ kind: "ended", proof });
const unknown = (reason: string): Liveness => ({ kind: "unknown", reason });

export function livenessOf(facts: WorkerFacts): Liveness {
  switch (facts.runtime) {
    case "not-started": return unknown("not started yet");
    case "other-machine": return unknown("runs on another computer");
    case "claude": return claudeLiveness(facts);
    case "codex": return codexLiveness(facts);
  }
}

// A live process wins over a settled job, because that job was resumed. So without the process list
// even a settled job proves nothing.
function claudeLiveness({ job, process, justSent }: ClaudeFacts): Liveness {
  if (process === "live") return running;
  if (typeof process === "object") return unknown(process.unread);
  if (job === "settled") return ended("job-settled");
  if (justSent) return unknown("just started");
  if (process === "gone") return ended("process-gone");
  if (process === "reused") return ended("pid-reused");
  return typeof job === "object" ? unknown(job.unread) : ended("not-running");
}

function codexLiveness(facts: CodexFacts): Liveness {
  if (facts.turn === "running") return running;
  if (facts.turn !== "finished") return unknown(facts.turn.unread);
  return facts.shutdown === "verified" ? ended("turn-finished") : unknown(facts.shutdown.unread);
}

const PROOF: Record<EndProof, string> = {
  "job-settled": "job finished", "process-gone": "process gone", "pid-reused": "process replaced by another",
  "turn-finished": "last turn finished", "not-running": "no job or process left",
};

export function describeLiveness(liveness: Liveness): string {
  if (liveness.kind === "running") return "still running";
  return liveness.kind === "ended" ? "not running (" + PROOF[liveness.proof] + ")" : "cannot be judged: " + liveness.reason;
}
