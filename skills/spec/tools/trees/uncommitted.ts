import { gitAt, type Git } from "../core/git";
import { ranOutOfTime, type Runner } from "../core/run";
import { uncommitted } from "../workspaces/changes";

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

// For whoever gives a folder away or moves it. One that can't be read has edits.
export function hasUncommittedChanges(tree: string, runner: Runner): boolean {
  const edits = uncommitted(gitAt(tree, runner));
  return !edits.ok || edits.value.paths.length > 0;
}
