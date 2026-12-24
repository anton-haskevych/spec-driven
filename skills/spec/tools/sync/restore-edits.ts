import { existsSync, lstatSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fastForward } from "../core/fast-forward";
import { gitFailureReason, type Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import type { Result } from "../core/result";
import type { FoundCopy } from "./read-copies";

// Puts somebody's unsaved work into a folder as edits nobody committed yet. Nothing that is in the folder is overwritten:
// when anything is in the way, the work goes into a folder of its own.

export type Restored = { folder: string; files: number; why?: string };

interface Restoring { git: Git; folder: string; gitAt(folder: string): Git; copy: FoundCopy }

export function restoreCopy({ git, folder, gitAt, copy }: Restoring): Result<Restored> {
  const parent = git.out(["rev-parse", "--verify", "-q", `${copy.sha}^1`]);
  if (!parent.ok) return { ok: false, reason: "the copy has no commit to start from" };
  const planned = copy.during ? { why: `it was made in the middle of a ${copy.during}` } : planHere(git, folder, parent.value, copy.sha);
  if ("tree" in planned) {
    const here = putHere(git, planned);
    // A failed step leaves the folder clean, at its own commit or at the copy's.
    return here.ok ? { ok: true, value: { folder, files: here.value } } : here;
  }
  const own = join(dirname(folder), `${basename(folder)}-edits-${copy.sha.slice(0, 7)}`);
  if (existsSync(own)) return { ok: true, value: { folder: own, files: copy.files, why: "it was put there before" } };
  const added = git.run(["worktree", "add", "-q", "--detach", own, parent.value], { timeoutMs: 120_000 });
  if (added.code !== 0) return { ok: false, reason: `git worktree add failed: ${gitFailureReason(added.stderr) || `exit ${added.code}`}` };
  const put = putTree(gitAt(own), copy.sha);
  return put.ok ? { ok: true, value: { folder: own, files: put.value, why: planned.why } } : put;
}

interface Plan { tree: string; forward?: string }

function planHere(git: Git, folder: string, parent: string, sha: string): Plan | { why: string } {
  const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=normal"]);
  if (status.code !== 0) return { why: "this folder can't be read" };
  if (status.stdout) return { why: "this folder has edits of its own" };
  const isAhead = git.run(["merge-base", "--is-ancestor", "HEAD", parent]).code === 0;
  const merged = isAhead ? { kind: "clean" as const, tree: `${sha}^{tree}` } : mergeTree(git, "HEAD", sha);
  if (merged.kind === "conflict") return { why: `it conflicts with this folder in ${merged.paths.slice(0, 5).join(", ")}` };
  if (merged.kind === "failed") return { why: merged.reason };
  const inTheWay = blockers(git, folder, merged.tree);
  if (!inTheWay.ok) return { why: inTheWay.reason };
  if (inTheWay.value.length) return { why: `${inTheWay.value.slice(0, 5).join(", ")} ${inTheWay.value.length === 1 ? "is" : "are"} here already and not in Git` };
  return { tree: merged.tree, ...(isAhead && { forward: parent }) };
}

// Git overwrites an ignored file without a word. In a clean folder whatever is at the place of a new file is one.
function blockers(git: Git, folder: string, tree: string): Result<string[]> {
  const added = git.out(["diff-tree", "-r", "--name-only", "--no-renames", "--diff-filter=A", "-z", "HEAD", tree]), known = git.out(["ls-files", "-z"]);
  if (!added.ok) return added;
  if (!known.ok) return known;
  const tracked = new Set(known.value.split("\0")), at = (path: string) => lstatSync(join(folder, path), { throwIfNoEntry: false });
  return { ok: true, value: [...new Set(added.value.split("\0").filter(Boolean).flatMap((path) => {
    // A folder on the way to it can be a file here.
    const above = path.split("/").slice(0, -1).map((_, depth, all) => all.slice(0, depth + 1).join("/")).find((each) => !tracked.has(each) && at(each) && !at(each)!.isDirectory());
    if (above) return [above];
    const there = at(path);
    return there && !(there.isDirectory() && [...tracked].some((each) => each.startsWith(`${path}/`))) ? [path] : [];
  }))] };
}

function putHere(git: Git, { tree, forward }: Plan): Result<number> {
  // The work of the copy stays edits. Only the commits before it move the branch.
  const moved = forward === undefined ? { ok: true as const } : fastForward(git, forward);
  return moved.ok ? putTree(git, tree) : moved;
}

function putTree(git: Git, tree: string): Result<number> {
  const changed = git.out(["diff-tree", "-r", "--name-only", "--no-renames", "-z", "HEAD", tree]);
  if (!changed.ok) return changed;
  const put = git.run(["read-tree", "-m", "-u", "HEAD", tree]);
  if (put.code !== 0) return { ok: false, reason: `git read-tree failed: ${gitFailureReason(put.stderr) || `exit ${put.code}`}` };
  const unstaged = git.out(["reset", "-q", "--mixed", "HEAD"]);
  return unstaged.ok ? { ok: true, value: changed.value.split("\0").filter(Boolean).length } : unstaged;
}
