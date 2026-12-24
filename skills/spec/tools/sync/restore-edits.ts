import { copyFileSync, existsSync, lstatSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fastForward } from "../core/fast-forward";
import { gitFailureReason, type Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import type { Result } from "../core/result";
import { canonicalPath } from "../workspaces/list";
import { changedBetween } from "./left-copies";
import type { FoundCopy } from "./read-copies";

// Puts somebody's unsaved work into a folder as edits nobody committed yet. Nothing that is in the folder is overwritten:
// when anything is in the way, the work goes into a folder of its own. One that was stopped half way is gone on with by the
// next one, so nothing but the files says how far it got.

export type Restored = { folder: string; files: number; why?: string };

interface Restoring { git: Git; folder: string; gitAt(folder: string): Git; copy: FoundCopy }

export function restoreCopy({ git, folder, gitAt, copy }: Restoring): Result<Restored> {
  const parent = git.out(["rev-parse", "--verify", "-q", `${copy.sha}^1`]);
  if (!parent.ok) return { ok: false, reason: "the copy has no commit to start from" };
  const here: Put = copy.during ? { kind: "in the way", why: `it was made in the middle of a ${copy.during}` } : restoreHere(git, folder, parent.value, copy.sha);
  switch (here.kind) {
    case "put": return { ok: true, value: { folder, files: here.files } };
    case "failed": return { ok: false, reason: here.reason };
    case "in the way": return restoreBeside({ git, folder, gitAt, copy }, parent.value, here.why);
  }
}

// `in the way`: nothing was changed.
type Put = { kind: "put"; files: number } | { kind: "in the way"; why: string } | { kind: "failed"; reason: string };

function restoreHere(git: Git, folder: string, parent: string, sha: string): Put {
  const isAhead = git.run(["merge-base", "--is-ancestor", "HEAD", parent]).code === 0;
  if (!isAhead) {
    const merged = mergeTree(git, "HEAD", sha);
    if (merged.kind === "conflict") return { kind: "in the way", why: `it conflicts with this folder in ${merged.paths.slice(0, 5).join(", ")}` };
    if (merged.kind === "failed") return { kind: "in the way", why: merged.reason };
    return putTree(git, folder, merged.tree);
  }
  // The work of the copy stays edits. Only the commits before it move the branch.
  return putTree(git, folder, `${sha}^{tree}`, parent);
}

const MOST_FOLDERS = 9;

function restoreBeside({ git, folder, gitAt, copy }: Restoring, parent: string, why: string): Result<Restored> {
  const name = join(dirname(folder), `${basename(folder)}-edits-${copy.sha.slice(0, 7)}`);
  for (let nth = 1; nth <= MOST_FOLDERS; nth++) {
    const own = nth === 1 ? name : `${name}-${nth}`, isThere = existsSync(own), there = gitAt(own);
    // Twice, because Git still knows a folder that somebody deleted, and locks one that it didn't finish.
    const added = isThere ? undefined : git.run(["worktree", "add", "-q", "--force", "--force", "--detach", own, parent], { timeoutMs: 120_000 });
    if (added && added.code !== 0) return { ok: false, reason: `git worktree add failed: ${gitFailureReason(added.stderr) || `exit ${added.code}`}` };
    if (isThere && !isFolderAt(there, own, parent)) continue;
    const put = putTree(there, own, `${copy.sha}^{tree}`);
    if (put.kind === "put") return { ok: true, value: { folder: own, files: put.files, why } };
    if (put.kind === "failed") return { ok: false, reason: put.reason };
    // Somebody worked there, or it was stopped in the middle of a file. Nobody can tell, so it stays as it is.
    if (!isThere) return { ok: false, reason: put.why };
  }
  return { ok: false, reason: `${name} and ${MOST_FOLDERS - 1} more like it are in use` };
}

function isFolderAt(git: Git, folder: string, commit: string): boolean {
  const said = git.out(["rev-parse", "--show-toplevel", "HEAD"]), [top = "", head] = said.ok ? said.value.split("\n") : [];
  return head === commit && canonicalPath(top) === canonicalPath(folder);
}

// `forward`: where the branch goes first. Works on an index of its own, so a stop leaves no lock behind and the folder's own
// index stays at its commit: what was put there are edits.
function putTree(git: Git, folder: string, tree: string, forward?: string): Put {
  const scratch = mkdtempSync(join(tmpdir(), "spec-restore-")), env = { GIT_INDEX_FILE: join(scratch, "index") };
  try {
    const was = folderTree(git, env), head = git.out(["rev-parse", "HEAD"]);
    if (!was.ok || !head.ok) return { kind: "in the way", why: "this folder can't be read" };
    const own = changedBetween(git, "HEAD", was.value), open = changedBetween(git, was.value, tree), all = changedBetween(git, forward ?? "HEAD", tree);
    if (!own.ok || !open.ok || !all.ok) return { kind: "in the way", why: "this folder can't be compared with the copy" };
    const isMoving = forward !== undefined && head.value !== forward;
    // Files that are as in the copy already are those of a restore that was stopped.
    if (own.value.length && (isMoving || own.value.some((path) => open.value.includes(path)))) return { kind: "in the way", why: "this folder has edits of its own" };
    const inTheWay = blockers(git, folder, was.value, tree, env);
    if (!inTheWay.ok) return { kind: "in the way", why: inTheWay.reason };
    if (inTheWay.value.length) return { kind: "in the way", why: `${inTheWay.value.slice(0, 5).join(", ")} ${inTheWay.value.length === 1 ? "is" : "are"} here already and not in Git` };
    const moved = isMoving ? fastForward(git, forward) : undefined;
    if (moved && !moved.ok) return { kind: "in the way", why: moved.reason };
    const from = moved ? folderTree(git, env) : was;
    if (!from.ok) return { kind: "failed", reason: from.reason };
    const put = git.run(["read-tree", "-m", "-u", from.value, tree], { env });
    return put.code === 0 ? { kind: "put", files: all.value.length } : { kind: "failed", reason: `git read-tree failed: ${gitFailureReason(put.stderr) || `exit ${put.code}`}` };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

type OwnIndex = { GIT_INDEX_FILE: string };

// Everything that is in the folder, as a tree. Starts from the real index, or Git would read every file again.
function folderTree(git: Git, env: OwnIndex): Result<string> {
  const real = git.out(["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  if (!real.ok) return real;
  if (existsSync(real.value)) copyFileSync(real.value, env.GIT_INDEX_FILE);
  const added = git.out(["add", "-A", "."], { env });
  return added.ok ? git.out(["write-tree"], { env }) : added;
}

// Git overwrites an ignored file without a word. Whatever is at the place of a new file and not in `here` is one.
function blockers(git: Git, folder: string, here: string, tree: string, env: OwnIndex): Result<string[]> {
  const added = git.out(["diff-tree", "-r", "--name-only", "--no-renames", "--diff-filter=A", "-z", here, tree]), known = git.out(["ls-files", "-z"], { env });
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
