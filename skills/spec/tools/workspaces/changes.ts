import { uncredited } from "../publish/doc-receipts";
import { gitFailureReason, type Git } from "../core/git";
import { parsePorcelainZ } from "../core/git-status";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { HELD_COMMITS } from "../publish/held-commits";

// What a tree holds that no remote has: commits on no remote ref, and uncommitted paths. `ahead` is left out
// when the repo has no remote at all (every commit would then count) or the count can't be read: the board
// shows what it knows.
export interface TreeWork {
  ahead?: number;
  edited: number;
}

export function treeWork(git: Git): Result<TreeWork> {
  const edits = uncommitted(git);
  if (!edits.ok) return edits;
  const ahead = commitsOnNoRemote(git);
  const edited = edits.value.paths.length;
  return { ok: true, value: ahead.ok && ahead.value.kind === "count" ? { ahead: ahead.value.commits, edited } : { edited } };
}

// `tracked`: without the files Git has never seen.
export interface Uncommitted { paths: string[]; tracked: string[] }

// What a folder holds that no commit has. This is the only place that decides it, so that everybody who gives a folder away,
// closes a session or merges sees the same. A folder that is gone or can't be read is an error, never "nothing".
// Repo-relative, as porcelain prints them; a new folder is one `dir/` entry, and a move leaves both of its paths. No
// pathspec: a glob makes status walk every untracked directory, and literal spec roots would hide code.
// --no-optional-locks keeps status from rewriting the index under the session that works there.
export const UNCOMMITTED = ["--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=normal"] as const;

// `folder`: another one than where `git` is.
export function uncommitted(git: Git, folder?: string): Result<Uncommitted> {
  const status = git.run(folder === undefined ? UNCOMMITTED : ["-C", folder, ...UNCOMMITTED]);
  if (status.code !== 0) return { ok: false, reason: `git status failed: ${gitFailureReason(status.stderr) || `exit ${status.code}`}` };
  const tracked = status.stdout.split("\0").filter((entry) => !entry.startsWith("?? ")).join("\0");
  return { ok: true, value: { paths: parsePorcelainZ(status.stdout), tracked: parsePorcelainZ(tracked) } };
}

// For `git rev-list --not`: everything some remote is known to have.
export const ON_A_REMOTE = ["--remotes", HELD_COMMITS] as const;

// What may be sent to origin, or was, is another question than what is safe somewhere. Another remote can be a private one.
export const ON_ORIGIN = ["--remotes=origin", HELD_COMMITS] as const;

export type RemoteCount = { kind: "no-remote" } | { kind: "count"; commits: number };

export function commitsOnNoRemote(git: Git): Result<RemoteCount> {
  const remote = hasRemote(git);
  if (!remote.ok) return remote;
  if (!remote.value) return { ok: true, value: { kind: "no-remote" } };
  const counted = commitsNotOn(git, ON_A_REMOTE);
  return counted.ok ? { ok: true, value: { kind: "count", commits: counted.value } } : counted;
}

// As above, and also not in `known`: commits seen on the remote that no ref here says so of. One that is missing here
// doesn't matter. Undefined: it couldn't be counted.
export async function commitsNowhereElse(runner: AsyncRunner, path: string, known: readonly string[]): Promise<number | undefined> {
  const counted = await runner.run(["git", "rev-list", "--count", "--ignore-missing", "HEAD", "--not", ...ON_A_REMOTE, ...known], { cwd: path });
  return counted.code === 0 ? Number(counted.stdout.trim()) : undefined;
}

// With no remote at all every commit would count as unpushed, so callers count none instead.
export function hasRemote(git: Git): Result<boolean> {
  const remotes = git.out(["remote"]);
  return remotes.ok ? { ok: true, value: remotes.value !== "" } : remotes;
}

// Which of `paths` (root-relative literals, never globs) hold work no remote has: uncommitted, or changed in a
// commit on no remote ref. `--cc` lists a merge's file only when it differs from every parent (a resolution);
// a clean merge's files are its parents' work.
export function unsavedPaths(git: Git, paths: readonly string[]): Result<string[]> {
  const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all", "--", ...paths]);
  if (status.code !== 0) return { ok: false, reason: `git status failed: ${gitFailureReason(status.stderr) || `exit ${status.code}`}` };
  const remote = hasRemote(git);
  if (!remote.ok) return remote;
  const committed = remote.value ? commitsOnNoRemotePaths(git, paths) : { ok: true as const, value: [] };
  if (!committed.ok) return committed;
  return { ok: true, value: [...new Set([...parsePorcelainZ(status.stdout), ...committed.value])].sort() };
}

function commitsOnNoRemotePaths(git: Git, paths: readonly string[]): Result<string[]> {
  const log = git.run(["--no-optional-locks", "log", "--cc", "--format=", "--name-only", "-z", "HEAD", "--not", ...ON_A_REMOTE, "--", ...paths]);
  if (log.code !== 0) return { ok: false, reason: `git log failed: ${gitFailureReason(log.stderr) || `exit ${log.code}`}` };
  try { return { ok: true, value: uncredited(git, splitTrimmedZ(log.stdout)) }; }
  catch (error) { return { ok: false, reason: error instanceof Error ? error.message : "cannot read publication receipts" }; }
}

function splitTrimmedZ(output: string): string[] {
  return output.split("\0").map((path) => path.trim()).filter((path) => path !== "");
}

// Commits on HEAD that none of `excluded` (refs, shas, or rev-list's `--remotes`) holds.
export function commitsNotOn(git: Git, excluded: readonly string[]): Result<number> {
  const counted = git.out(["rev-list", "--count", "HEAD", "--not", ...excluded]);
  return counted.ok ? { ok: true, value: Number(counted.value) } : counted;
}

// The paths `head`'s own non-merge commits touch beyond `excluded`; a merge commit's files are its parents' work.
export function ownCommitPaths(git: Git, head: string, excluded: readonly string[]): Result<string[]> {
  const log = git.run(["log", "--no-merges", "--format=", "--name-only", "-z", head, "--not", ...excluded]);
  if (log.code !== 0) return { ok: false, reason: `git log failed: ${gitFailureReason(log.stderr) || `exit ${log.code}`}` };
  return { ok: true, value: [...new Set(splitTrimmedZ(log.stdout))].sort() };
}
