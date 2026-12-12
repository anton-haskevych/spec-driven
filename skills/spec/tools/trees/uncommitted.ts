import type { Git } from "../core/git";
import type { Runner } from "../core/run";

// Unforced removal can discard edits hidden by skip-worktree (S) or assume-unchanged (lowercase).
export function verifiedIndexForRemoval(git: Git, path?: string): boolean {
  const cwd = path === undefined ? [] : ["-C", path];
  const index = git.run([...cwd, "--no-optional-locks", "ls-files", "--cached", "-v", "-z"]);
  if (index.code !== 0 || index.stderr) return false;
  const entries = index.stdout.split("\0");
  return entries.pop() === "" && entries.every((entry) => entry.startsWith("H ") && entry.length > 2);
}

// One tree only: across every tree this stats every file (project ledger). --no-optional-locks keeps status
// from rewriting the index under the session working there; untracked dirs are listed, not walked.
export function hasUncommittedChanges(tree: string, runner: Runner): boolean {
  const status = runner.run(["git", "--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=normal"], { cwd: tree });
  return status.code !== 0 || status.stdout.length > 0;
}
