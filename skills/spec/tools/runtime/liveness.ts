// The one answer to "is this worker still running?". Readers bring facts, and nothing else decides.

// "unread" is a fact of its own: a read that failed is never the same as finding nothing.
export interface Unread { unread: string }

// "asking" ended its turn on text.
export type JobFact = "settled" | "asking" | "open" | "none" | Unread;
// Claude keeps the process of a job open and "idle" for an hour after its last turn.
export type ProcessFact = "live" | "idle" | "gone" | "reused" | "none" | Unread;

// What a reserved worker did with the claim on its phase. "released" means it took the claim and gave it back.
export type ClaimFact = "held" | "released" | "none";

export type ClaudeFacts = {
  runtime: "claude";
  job: JobFact;
  process: ProcessFact;
  // Sent or changed moments ago: its job file can appear before its process record.
  justSent: boolean;
  // Something it started is still running or queued, and can start its next turn.
  inFlight?: boolean;
  claim?: ClaimFact;
};

export type CodexFacts =
  | { runtime: "codex"; turn: "running" }
  | { runtime: "codex"; turn: Unread }
  | { runtime: "codex"; turn: "finished"; shutdown: "verified" | Unread };

// Nobody can ask a cloud session anything. Its host sees pushes or nothing, so it can't say that one is over. Whether the
// worker is on its way or left is in its row.
export type CloudFacts = { runtime: "claude-cloud" | "codex-cloud"; pushes: "recent" | Unread; row?: "on its way" | "left" };

// What a host can say.
export type HostFacts = ClaudeFacts | CodexFacts | CloudFacts;

// The same facts from a list that may not be this session's own. Only a process seen working is certain then.
export function doubted(facts: HostFacts, unread: string): HostFacts {
  switch (facts.runtime) {
    case "claude": return facts.process === "live" || typeof facts.process === "object" ? facts : { ...facts, process: { unread } };
    case "codex": case "codex-cloud": case "claude-cloud": return facts;
  }
}

export type WorkerFacts = HostFacts | { runtime: "not-started" } | { runtime: "other-machine" };

const JUST_SENT_MS = 2 * 60_000;

// An unreadable or future time counts as moments ago: it can only make a worker hold.
export function momentsAgo(at: string | undefined, now: Date): boolean {
  return !(now.getTime() - Date.parse(at ?? "") >= JUST_SENT_MS);
}

export type EndProof = "job-settled" | "handed-off" | "process-gone" | "pid-reused" | "turn-finished" | "not-running" | "left";

export type Liveness =
  | { kind: "running" }
  | { kind: "ended"; proof: EndProof }
  // "starting": sent moments ago, and its process has not shown up yet.
  | { kind: "unknown"; reason: string; starting?: true };

const running: Liveness = { kind: "running" };
const ended = (proof: EndProof): Liveness => ({ kind: "ended", proof });
const unknown = (reason: string) => ({ kind: "unknown", reason } as const);

export function livenessOf(facts: WorkerFacts): Liveness {
  switch (facts.runtime) {
    case "not-started": return unknown("not started yet");
    case "other-machine": return unknown("runs on another computer");
    case "claude": return claudeLiveness(facts);
    case "codex": return codexLiveness(facts);
    case "codex-cloud": case "claude-cloud": return cloudLiveness(facts);
  }
}

// Its last words never matter, only whether it let go of its phase. One that asks before it took the claim still waits.
// Claude may keep calling a job that handed off "working". One that changed a moment ago may have woken up since its
// process was read. What a job that cannot be read still has in flight is unknown.
function idleLiveness({ job, claim, inFlight, justSent }: ClaudeFacts): Liveness {
  if (inFlight) return running;
  if (job === "settled" && claim !== "held") return ended("job-settled");
  const stopped = job === "asking" || (job === "open" && !justSent);
  return stopped && claim === "released" ? ended("handed-off") : running;
}

// A live process wins over a settled job, because that job was resumed. So without the process list
// even a settled job proves nothing.
function claudeLiveness(facts: ClaudeFacts): Liveness {
  const { job, process: seen, justSent } = facts;
  if (seen === "live") return running;
  if (seen === "idle") return idleLiveness(facts);
  if (typeof seen === "object") return unknown(seen.unread);
  if (job === "settled") return ended("job-settled");
  if (justSent) return seen === "none" ? { ...unknown("just started"), starting: true } : unknown("its process stopped moments ago");
  if (seen === "gone") return ended("process-gone");
  if (seen === "reused") return ended("pid-reused");
  return typeof job === "object" ? unknown(job.unread) : ended("not-running");
}

function codexLiveness(facts: CodexFacts): Liveness {
  if (facts.turn === "running") return running;
  if (facts.turn !== "finished") return unknown(facts.turn.unread);
  return facts.shutdown === "verified" ? ended("turn-finished") : unknown(facts.shutdown.unread);
}

// What is saved of it comes first: a late push brings nobody back.
function cloudLiveness({ pushes, row }: CloudFacts): Liveness {
  if (row === "left") return ended("left");
  if (pushes === "recent") return running;
  return row === "on its way" ? { ...unknown(pushes.unread), starting: true } : unknown(pushes.unread);
}

const PROOF: Record<EndProof, string> = {
  "job-settled": "job finished", "handed-off": "handed off and idle", "process-gone": "process gone", "pid-reused": "process replaced by another",
  "turn-finished": "last turn finished", "not-running": "no job or process left", left: "its launch is closed",
};

export function describeLiveness(liveness: Liveness): string {
  if (liveness.kind === "running") return "still running";
  return liveness.kind === "ended" ? "not running (" + PROOF[liveness.proof] + ")" : "cannot be judged: " + liveness.reason;
}
