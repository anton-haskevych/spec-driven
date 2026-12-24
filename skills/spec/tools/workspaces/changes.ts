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
  const paths = uncommittedPaths(git);
  if (!paths.ok) return paths;
  const ahead = commitsOnNoRemote(git);
  const edited = paths.value.length;
  return { ok: true, value: ahead.ok && ahead.value.kind === "count" ? { ahead: ahead.value.commits, edited } : { edited } };
}

// Repo-relative, as porcelain prints them; a new folder is one `dir/` entry. No pathspec: a glob makes status
// walk every untracked directory, and literal spec roots would hide code.
export function uncommittedPaths(git: Git): Result<string[]> {
  const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=normal"]);
  if (status.code !== 0) return { ok: false, reason: `git status failed: ${gitFailureReason(status.stderr) || `exit ${status.code}`}` };
  return { ok: true, value: parsePorcelainZ(status.stdout) };
}

export type RemoteCount = { kind: "no-remote" } | { kind: "count"; commits: number };

export function commitsOnNoRemote(git: Git): Result<RemoteCount> {
  const remote = hasRemote(git);
  if (!remote.ok) return remote;
  if (!remote.value) return { ok: true, value: { kind: "no-remote" } };
  const counted = commitsNotOn(git, ["--remotes", HELD_COMMITS]);
  return counted.ok ? { ok: true, value: { kind: "count", commits: counted.value } } : counted;
}

// As above, and also not in `known`: commits seen on the remote that no ref here says so of. One that is missing here
// doesn't matter. Undefined: it couldn't be counted.
export async function commitsNowhereElse(runner: AsyncRunner, path: string, known: readonly string[]): Promise<number | undefined> {
  const counted = await runner.run(["git", "rev-list", "--count", "--ignore-missing", "HEAD", "--not", "--remotes", HELD_COMMITS, ...known], { cwd: path });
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
  const log = git.run(["--no-optional-locks", "log", "--cc", "--format=", "--name-only", "-z", "HEAD", "--not", "--remotes", HELD_COMMITS, "--", ...paths]);
  if (log.code !== 0) return { ok: false, reason: `git log failed: ${gitFailureReason(log.stderr) || `exit ${log.code}`}` };
  return { ok: true, value: splitTrimmedZ(log.stdout) };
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
