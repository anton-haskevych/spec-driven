import { projectChanged } from "./command-change";
import { gitFailureReason, type Git } from "./git";
import type { RunOptions, RunResult } from "./run";

export type PushOutcome = { kind: "pushed" } | { kind: "refused" } | { kind: "offline"; reason: string };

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

// `git push --porcelain` prints one `<flag>\t<from>:<to>\t<summary>` line per ref it got an answer for;
// `!` is a refusal, whether from the client's lease check or the server's old-value check.
export function pushOutcome(result: RunResult, ref: string, upToDate: "pushed" | "refused" = "pushed"): PushOutcome {
  const line = refLine(result, ref);
  if (!line) return { kind: "offline", reason: gitFailureReason(result.stderr) || `exit ${result.code}` };
  if (line.startsWith("=")) return { kind: upToDate };
  return line.startsWith("!") ? { kind: "refused" } : { kind: "pushed" };
}

// Lost races read as refused and are tried again; a server rule or hook that turns the push down would only
// say the same thing five times.
const LOST_RACE = /^(?:\[rejected\] \((?:stale info|non-fast-forward|fetch first)\)|\[remote rejected\] \((?:failed to update ref|incorrect old value provided)\))$/;
const REMOTE_REJECTED = /^\[remote rejected\] \((.+)\)$/;

export function reply(result: RunResult, ref: string) {
  const line = refLine(result, ref);
  if (line?.startsWith("!")) {
    const summary = line.split("\t")[2]?.trim() ?? "";
    if (LOST_RACE.test(summary)) return "race";
    return /^\[(remote )?rejected\]/.test(summary) ? "rejected" : "unknown";
  }
  if (line && /^[ =*+]/.test(line)) return "accepted";
  if (result.code === 1 && !result.stdout && /^error: failed to push some refs/m.test(result.stderr)
    && !/^fatal:|^remote:|disconnect|timed out/im.test(result.stderr)) return "rejected";
  return "unknown";
}

export function pushDeclined(result: RunResult, ref: string): string | undefined {
  const line = refLine(result, ref);
  if (!line?.startsWith("!")) return undefined;
  const summary = line.split("\t")[2]?.trim() ?? "";
  if (reply(result, ref) === "race") return undefined;
  return REMOTE_REJECTED.exec(summary)?.[1];
}

export function rejectionReason(result: RunResult, ref: string): string {
  const remote = result.stderr.split("\n").find(line => line.startsWith("remote: ") && line.trim() !== "remote:");
  return remote?.trim() || pushDeclined(result, ref) || gitFailureReason(result.stderr) || "rejected";
}

export function refLine(result: RunResult, ref: string): string | undefined {
  return result.stdout.split("\n").find((candidate) => candidate.split("\t")[1]?.endsWith(`:${ref}`));
}
