import { projectChanged } from "./command-change";
import { gitFailureReason, type Git } from "./git";
import type { RunOptions, RunResult } from "./run";
import type { OperationOutcome } from "./operation-outcome";

type PushReply = Exclude<OperationOutcome, { kind: "never" | "outstanding" }>;

export type PushOutcome = { kind: "failed"; reason: string } | { kind: "pushed" } | { kind: "refused" } | { kind: "offline"; reason: string };

export const REMOTE_TIMEOUT_MS = 10_000;

// A shared write must never wait on a credential prompt.
export const NETWORK: Omit<RunOptions, "cwd"> = { timeoutMs: REMOTE_TIMEOUT_MS, env: { GIT_TERMINAL_PROMPT: "0" } };

// For a push that nobody asked for: a person's settings can send tags or submodules along.
export const NOTHING_ELSE = ["--no-follow-tags", "--recurse-submodules=no"] as const;

// A push that runs the project's own pre-push hooks, which can be its tests. Longer than that hangs.
export const PUSH_WITH_HOOKS: Omit<RunOptions, "cwd"> = { timeoutMs: 10 * 60_000 };

// `expected` "" is a create-only lease. --no-verify: some repos' pre-push hooks run the test suite.
export function leasePush(git: Git, ref: string, expected: string, refspec: string, destination?: string): PushOutcome {
  const result = pushOutcome(leasePushRun(git, ref, expected, refspec, destination), ref);
  if (result.kind === "pushed") projectChanged();
  return result;
}

export function leasePushRun(git: Git, ref: string, expected: string, refspec: string, destination?: string): RunResult {
  return git.run(["push", "--porcelain", "--no-verify", `--force-with-lease=${ref}:${expected}`, ...(destination ? ["--", destination] : ["origin"]), refspec], NETWORK);
}

// Keep the leased ref port's vocabulary. Only a lost comparison permits replanning.
export function pushOutcome(result: RunResult, ref: string, upToDate: "pushed" | "refused" = "pushed"): PushOutcome {
  const outcome = reply(result, ref, upToDate);
  switch (outcome.kind) {
    case "confirmed": return { kind: "pushed" };
    case "conflict": return { kind: "refused" };
    case "denied": return { kind: "failed", reason: outcome.reason };
    case "unknown": return { kind: "offline", reason: outcome.reason };
  }
}

const LOST_RACE = /^(?:\[rejected\] \((?:stale info|non-fast-forward|fetch first)\)|\[remote rejected\] \((?:failed to update ref|incorrect old value provided)\))$/;

export function reply(result: RunResult, ref: string, upToDate: "pushed" | "refused" = "pushed"): PushReply {
  const { stdout, stderr, code } = result;
  const rows = stdout.split("\n").filter(line => line.split("\t")[1]?.endsWith(":" + ref));
  const reason = gitFailureReason(stderr) || "exit " + code;
  const unknown = { kind: "unknown", reason } as const;
  if (code === 1 && !stdout && /^error: failed to push some refs/m.test(stderr)
    && !/^fatal:|^remote:|disconnect|timed out/im.test(stderr)) return { kind: "denied", reason };
  if (rows.length !== 1) return unknown;
  const [flag, , summary, ...extra] = rows[0]!.split("\t");
  if (summary === undefined || extra.length) return unknown;
  if (flag === "=" && upToDate === "refused") return { kind: "conflict" };
  if (flag && /^[ =*+-]$/.test(flag)) return { kind: "confirmed" };
  if (flag !== "!") return unknown;
  if (LOST_RACE.test(summary)) return { kind: "conflict" };
  if (summary === "[rejected] (atomic push failed)") return unknown;
  const denial = /^\[(?:remote )?rejected\] \((.+)\)$/.exec(summary);
  if (!denial) return unknown;
  const remote = stderr.split("\n").find(line => line.startsWith("remote: ") && line.trim() !== "remote:");
  return { kind: "denied", reason: remote?.trim() || denial[1]! };
}
