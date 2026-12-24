import { gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";
import { emptyTree } from "./outgoing-commits";

// What became of a copy's files in its folder.

export interface Whereabouts {
  files: string[];
  // Neither edited now nor in a commit.
  lost: string[];
}

// `edited`: what is edited in the folder the copy was made in. Absent: this is another one. What is edited or committed here
// didn't start from the copy then, so only the very same version counts.
export function whereaboutsOf(git: Git, sha: string, edited?: readonly string[]): Result<Whereabouts> {
  const start = git.run(["merge-base", "HEAD", sha]);
  if (start.code > 1) return { ok: false, reason: gitFailureReason(start.stderr) };
  const base = start.stdout.trim() || emptyTree(git);
  const files = changedBetween(git, base, sha), unlike = changedBetween(git, "HEAD", sha), moved = changedBetween(git, base, "HEAD");
  if (!files.ok) return files;
  if (!unlike.ok) return unlike;
  if (!moved.ok) return moved;
  const goesOn = new Set(edited), open = files.value.filter((path) => unlike.value.includes(path) && !goesOn.has(path));
  if (!edited) return { ok: true, value: { files: files.value, lost: open } };
  // A newer version was committed when a commit of this folder changed the file and it is still changed.
  const candidates = open.filter((path) => moved.value.includes(path)), committed = candidates.length ? committedSince(git, sha) : undefined;
  if (committed && !committed.ok) return committed;
  return { ok: true, value: { files: files.value, lost: open.filter((path) => !moved.value.includes(path) || !committed?.value.has(path)) } };
}

export function changedBetween(git: Git, from: string, to: string): Result<string[]> {
  const changed = git.run(["diff-tree", "-r", "--name-only", "--no-renames", "-z", from, to]);
  return changed.code === 0 ? { ok: true, value: changed.stdout.split("\0").filter(Boolean) } : { ok: false, reason: `git diff-tree failed: ${gitFailureReason(changed.stderr)}` };
}

const MOST_STEPS = "500";

// By the folder's own log, each commit against what was there before. A merge can bring somebody else's version of a file, a
// rebase an older one of one's own, and neither says that the edits went anywhere.
function committedSince(git: Git, sha: string): Result<Set<string>> {
  const made = git.out(["log", "-1", "--format=%ct", sha]), log = git.out(["log", "-g", `--max-count=${MOST_STEPS}`, "--date=unix", "--format=%H%x00%gd%x00%gs", "HEAD", "--"]);
  if (!made.ok) return made;
  if (!log.ok) return log;
  const steps = log.value.split("\n").map((line) => line.split("\0"));
  const pairs = steps.flatMap(([after, when = "", what = ""], at) => {
    const before = steps[at + 1]?.[0], seconds = Number(/\{(\d+)\}/.exec(when)?.[1]);
    return before && what.startsWith("commit") && seconds > Number(made.value) ? [`${after} ${before}\n`] : [];
  });
  if (!pairs.length) return { ok: true, value: new Set() };
  const changed = git.run(["diff-tree", "--stdin", "-r", "--name-only", "--no-renames", "--no-commit-id", "-z"], { stdin: pairs.join("") });
  return changed.code === 0 ? { ok: true, value: new Set(changed.stdout.split("\0").filter(Boolean)) } : { ok: false, reason: `git diff-tree failed: ${gitFailureReason(changed.stderr)}` };
}
