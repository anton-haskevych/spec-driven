import type { Git } from "../core/git";
import { ranOutOfTime, type Runner } from "../core/run";

// A filesystem monitor that stopped answering would hang every read that asks it.
export const NO_MONITOR = ["-c", "core.fsmonitor=false"] as const;
export const READ_LIMIT_MS = 10_000;

// Unforced removal can discard edits hidden by skip-worktree (S) or assume-unchanged (lowercase).
export function readIndexForRemoval(git: Git, path?: string): "safe" | "unverified" | "timed out" {
  const cwd = path === undefined ? [] : ["-C", path];
  const index = git.run([...cwd, "--no-optional-locks", ...NO_MONITOR, "ls-files", "--cached", "-v", "-z"], { timeoutMs: READ_LIMIT_MS });
  if (ranOutOfTime(index)) return "timed out";
  if (index.code !== 0 || index.stderr) return "unverified";
  const entries = index.stdout.split("\0");
  return entries.pop() === "" && entries.every((entry) => entry.startsWith("H ") && entry.length > 2) ? "safe" : "unverified";
}

export const verifiedIndexForRemoval = (git: Git, path?: string): boolean => readIndexForRemoval(git, path) === "safe";

// One tree only: across every tree this stats every file (project ledger). --no-optional-locks keeps status
// from rewriting the index under the session working there; untracked dirs are listed, not walked.
export function hasUncommittedChanges(tree: string, runner: Runner): boolean {
  const status = runner.run(["git", "--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=normal"], { cwd: tree });
  return status.code !== 0 || status.stdout.length > 0;
}
