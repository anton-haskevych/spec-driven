import { gitFailureReason, type Git } from "../core/git";
import { parsePorcelainZ } from "../core/git-status";
import type { Result } from "../core/result";
import { ranOutOfTime, type Runner } from "../core/run";

export const READ_LIMIT_MS = 10_000;

// Unforced removal can discard edits hidden by skip-worktree (S) or assume-unchanged (lowercase).
export function readIndexForRemoval(git: Git, path?: string): "safe" | "unverified" | "timed out" {
  const cwd = path === undefined ? [] : ["-C", path];
  const index = git.run([...cwd, "--no-optional-locks", "ls-files", "--cached", "-v", "-z"], { timeoutMs: READ_LIMIT_MS });
  if (ranOutOfTime(index)) return "timed out";
  if (index.code !== 0 || index.stderr) return "unverified";
  const entries = index.stdout.split("\0");
  return entries.pop() === "" && entries.every((entry) => entry.startsWith("H ") && entry.length > 2) ? "safe" : "unverified";
}

export const verifiedIndexForRemoval = (git: Git, path?: string): boolean => readIndexForRemoval(git, path) === "safe";

// One tree only: across every tree this stats every file (project ledger). --no-optional-locks keeps status
// from rewriting the index under the session working there; untracked dirs are listed, not walked.
const STATUS = ["git", "--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=normal"];

export interface UnsavedEdits { paths: string[]; tracked: boolean }

// What somebody left in a folder. One that is gone or cannot be read is never "nothing".
export function unsavedEdits(tree: string, runner: Runner): Result<UnsavedEdits> {
  const status = runner.run(STATUS, { cwd: tree });
  if (status.code !== 0) return { ok: false, reason: tree + " cannot be read: " + (gitFailureReason(status.stderr) || "git status exit " + status.code) };
  // An untracked entry is the only kind that starts with "??". A rename's second part has no status of its own.
  const paths = parsePorcelainZ(status.stdout);
  return { ok: true, value: { paths, tracked: status.stdout.split("\0").filter(entry => entry.startsWith("?? ")).length < paths.length } };
}

export function hasUncommittedChanges(tree: string, runner: Runner): boolean {
  const status = runner.run(STATUS, { cwd: tree });
  return status.code !== 0 || status.stdout.length > 0;
}

// For a message only: a folder that is gone or cannot be read counts none.
export function uncommittedCount(tree: string, runner: Runner): number {
  const edits = unsavedEdits(tree, runner);
  return edits.ok ? edits.value.paths.length : 0;
}
