import { join } from "node:path";
import { gitFailureReason, type Git } from "../core/git";
import { parsePorcelainZ } from "../core/git-status";
import type { Result } from "../core/result";
import { runAll, type AsyncRunner, type RunJob, type RunResult } from "../core/run";
import { isSpecDocPath, locateSpecFile, specRoots } from "../core/spec-folders";
import type { ClassifiedWorkspace } from "./classify";
import type { Workspace } from "./list";

export interface WorkspaceSpecChanges {
  workspace: Workspace;
  specs: Result<string[]>;
}

export const SCAN_CONCURRENCY = 8;

const COMMITTED_SPEC_DOC_PATHSPECS = ["docs/specs", ":(glob)*/docs/specs/**"];

interface Query {
  command: "diff" | "status";
  job: RunJob;
  paths(stdout: string): string[];
}

export async function workspaceSpecChanges(runner: AsyncRunner, live: readonly ClassifiedWorkspace[], baseSha: string): Promise<WorkspaceSpecChanges[]> {
  const queries = live.map((classified) => specDocQueries(classified, baseSha));
  const results = await runAll(runner, queries.flat().map((query) => query.job), SCAN_CONCURRENCY);
  let next = 0;
  return live.map(({ workspace }, index) => {
    const own = queries[index]!.map((query) => ({ query, result: results[next++]! }));
    return { workspace, specs: specNames(workspace.path, own) };
  });
}

// The committed diff only finds something when the worktree has commits that are not on base. The
// uncommitted query names the roots on disk: a glob pathspec makes status walk every untracked dir.
function specDocQueries({ workspace, aheadOfBase }: ClassifiedWorkspace, baseSha: string): Query[] {
  const git = (args: string[], pathspecs: string[]): RunJob => ({ argv: ["git", "--no-optional-locks", ...args, "--", ...pathspecs], options: { cwd: workspace.path } });
  const roots = specRoots(workspace.path);
  const uncommitted: Query[] = roots.length === 0 ? [] : [{ command: "status", job: git(["status", "--porcelain", "-z", "--untracked-files=all"], roots), paths: parsePorcelainZ }];
  if (!aheadOfBase) return uncommitted;
  const committed: Query = { command: "diff", job: git(["diff", "--name-only", "-z", `${baseSha}...${workspace.head}`], COMMITTED_SPEC_DOC_PATHSPECS), paths: splitZ };
  return [committed, ...uncommitted];
}

function specNames(root: string, answered: ReadonlyArray<{ query: Query; result: RunResult }>): Result<string[]> {
  const failed = answered.find(({ result }) => result.code !== 0);
  if (failed) return { ok: false, reason: `git ${failed.query.command} failed: ${gitFailureReason(failed.result.stderr) || `exit ${failed.result.code}`}` };
  const paths = answered.flatMap(({ query, result }) => query.paths(result.stdout)).filter(isSpecDocPath);
  const names = paths.flatMap((path) => locateSpecFile(join(root, path))?.spec.name ?? []);
  return { ok: true, value: [...new Set(names)].sort() };
}

function splitZ(output: string): string[] {
  return output.split("\0").filter(Boolean);
}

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
  const counted = commitsNotOn(git, ["--remotes"]);
  return counted.ok ? { ok: true, value: { kind: "count", commits: counted.value } } : counted;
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
  const log = git.run(["--no-optional-locks", "log", "--cc", "--format=", "--name-only", "-z", "HEAD", "--not", "--remotes", "--", ...paths]);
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
  const log = git.run(["log", "--no-merges", "--format=", "--name-only", "-z", head, ...excluded.map((ref) => `^${ref}`)]);
  if (log.code !== 0) return { ok: false, reason: `git log failed: ${gitFailureReason(log.stderr) || `exit ${log.code}`}` };
  return { ok: true, value: [...new Set(splitTrimmedZ(log.stdout))].sort() };
}
