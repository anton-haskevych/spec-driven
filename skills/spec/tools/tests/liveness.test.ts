import { expect, test } from "bun:test";
import { livenessOf, type JobFact, type ProcessFact } from "../runtime/liveness";

const JOBS: JobFact[] = ["settled", "open", "none", { unread: "job file" }];

// One row per process fact. Columns follow JOBS. "?" is unknown.
const SETTLED_IN: [ProcessFact, string[]][] = [
  ["live", ["running", "running", "running", "running"]],
  ["gone", ["job-settled", "process-gone", "process-gone", "process-gone"]],
  ["reused", ["job-settled", "pid-reused", "pid-reused", "pid-reused"]],
  ["none", ["job-settled", "not-running", "not-running", "? job file"]],
  [{ unread: "process list" }, ["? process list", "? process list", "? process list", "? process list"]],
];
const JUST_SENT: [ProcessFact, string[]][] = [
  ["live", ["running", "running", "running", "running"]],
  ["gone", ["job-settled", "? its process stopped moments ago", "? its process stopped moments ago", "? its process stopped moments ago"]],
  ["reused", ["job-settled", "? its process stopped moments ago", "? its process stopped moments ago", "? its process stopped moments ago"]],
  ["none", ["job-settled", "? just started", "? just started", "? just started"]],
  [{ unread: "process list" }, ["? process list", "? process list", "? process list", "? process list"]],
];

function answer(facts: Parameters<typeof livenessOf>[0]) {
  const liveness = livenessOf(facts);
  return liveness.kind === "running" ? "running" : liveness.kind === "ended" ? liveness.proof : "? " + liveness.reason;
}

test.each([[false, SETTLED_IN], [true, JUST_SENT]] as const)("a Claude worker, just sent: %p", (justSent, table) => {
  for (const [process, expected] of table)
    expect(JOBS.map(job => answer({ runtime: "claude", job, process, justSent })), JSON.stringify(process)).toEqual(expected);
});

// Claude keeps an idle process for an hour. Columns: claim held, released, none, not known.
test.each([
  ["settled", ["running", "job-settled", "job-settled", "job-settled"]],
  ["asking", ["running", "handed-off", "running", "running"]],
  ["open", ["running", "handed-off", "running", "running"]],
  ["none", ["running", "running", "running", "running"]],
] as const)("an idle worker whose job is %s", (job, expected) => {
  const claims = ["held", "released", "none", undefined] as const;
  expect(claims.map(claim => answer({ runtime: "claude", job, process: "idle", justSent: false, claim }))).toEqual([...expected]);
});

test("an idle worker is running while its open job just changed, has work in flight or cannot be read", () => {
  const idle = { runtime: "claude", process: "idle", claim: "released" } as const;
  expect(answer({ ...idle, job: "open", justSent: true }), "it may have woken up between the two reads").toBe("running");
  expect(answer({ ...idle, job: "open", justSent: false, inFlight: true })).toBe("running");
  expect(answer({ ...idle, job: { unread: "job file" }, justSent: false })).toBe("running");
});

test("a Codex worker ends only with a finished turn and a verified shutdown", () => {
  expect(answer({ runtime: "codex", turn: "running" })).toBe("running");
  expect(answer({ runtime: "codex", turn: { unread: "daemon" } })).toBe("? daemon");
  expect(answer({ runtime: "codex", turn: "finished", shutdown: { unread: "terminals" } })).toBe("? terminals");
  expect(answer({ runtime: "codex", turn: "finished", shutdown: "verified" })).toBe("turn-finished");
});

test("a launch with no worker yet and another computer's worker are never judged", () => {
  expect(answer({ runtime: "not-started" })).toBe("? not started yet");
  expect(answer({ runtime: "other-machine" })).toBe("? runs on another computer");
});
