import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AsyncRunner } from "../core/run";
import { gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";
import { originTip, pinBranch } from "../publish/snapshot";
import { loadWorkspaces } from "../workspaces/list";
import type { TreeName } from "./naming";

// `ls-remote --exit-code` when origin answered and has no such branch.
const ABSENT = 2;

export interface AddedTree {
  kind: "reused-branch" | "took-over" | "created";
  path: string;
  // Why the fetch failed when the branch comes from the last fetched origin.
  offline?: string;
  // The published branch has commits that the kept local one lacks, and the reverse.
  diverged?: true;
}

// No tree has the branch yet: cut it from origin/<base>, freshly fetched. Never from local HEAD, never through the
// WorktreeCreate hook. `base` is the group's layout base: the default branch, or feat/<spec> for a lane.
export async function addTree(git: Git, name: TreeName, root: string, options: {
  cwd: string; runner: AsyncRunner; base: string; fetchTimeoutMs: number; beforeAdd: () => string | undefined;
}): Promise<Result<AddedTree>> {
  const { base, fetchTimeoutMs, beforeAdd } = options;
  const start = (args: string[], timeoutMs = fetchTimeoutMs) => options.runner.run(["git", ...args], { cwd: options.cwd, timeoutMs });
  const run = async (args: string[], timeoutMs = fetchTimeoutMs): Promise<Result<string>> => {
    const result = await start(args, timeoutMs);
    return result.code === 0 ? { ok: true, value: result.stdout.trim() }
      : { ok: false, reason: "git " + args[0] + " failed: " + (gitFailureReason(result.stderr) || "exit " + result.code) };
  };
  async function add(args: string[], tree: AddedTree): Promise<Result<AddedTree>> {
    const reason = beforeAdd();
    if (reason) return { ok: false, reason };
    const result = await run(["worktree", "add", "-q", ...args], 120_000);
    return result.ok ? { ok: true, value: tree } : result;
  }
  const stopped = beforeAdd();
  if (stopped) return { ok: false, reason: stopped };
  forgetDeletedFolder(git, name.branch);
  const path = freeFolder(root, name.folder);
  const fetched = await run(["fetch", "-q", "--no-write-fetch-head", "origin", name.branch]);
  if (git.run(["show-ref", "--verify", "--quiet", `refs/heads/${name.branch}`]).code === 0) {
    const diverged = fetched.ok && catchUp(git, name.branch) === "diverged";
    return add([path, name.branch], { kind: "reused-branch", path, ...(diverged && { diverged }) });
  }
  // Work may be published there, so only origin's own "no such branch" allows a new one.
  const absent = async () => (await start(["ls-remote", "--exit-code", "--heads", "origin", "refs/heads/" + name.branch])).code === ABSENT;
  if (fetched.ok || (originTip(git, name.branch).ok && !await absent()))
    return add(["--track", "-b", name.branch, path, `origin/${name.branch}`], { kind: "took-over", path, ...(!fetched.ok && { offline: fetched.reason }) });
  const pinned = await pinBranch(git, base, run);
  const tip = pinned.ok ? pinned : originTip(git, base);
  if (!tip.ok || !tip.value) return { ok: false, reason: `no origin/${base} to branch from` };
  const created: AddedTree = { kind: "created", path, ...(pinned.ok ? {} : { offline: pinned.reason }) };
  return add(["-b", name.branch, path, tip.value], created);
}

// Somebody deleted the folder and Git still lists it, so it refuses to check the branch out again. Only that one entry
// goes, and only when nothing is left at its path.
function forgetDeletedFolder(git: Git, branch: string): void {
  const trees = loadWorkspaces(git);
  const gone = trees.ok && trees.value.find(tree => tree.prunable && tree.branch === branch && !existsSync(tree.path));
  if (gone) git.run(["worktree", "remove", gone.path]);
}

// A local branch left by a deleted folder can be older than the published one. Commits only it has are kept.
function catchUp(git: Git, branch: string): "current" | "diverged" {
  const [local, published] = ["refs/heads/" + branch, "refs/remotes/origin/" + branch] as const;
  const contains = (tip: string, commit: string) => git.run(["merge-base", "--is-ancestor", commit, tip]).code === 0;
  if (contains(local, published)) return "current";
  if (!contains(published, local)) return "diverged";
  git.run(["branch", "-q", "-f", branch, published]);
  return "current";
}

function freeFolder(root: string, folder: string): string {
  let path = join(root, folder);
  for (let suffix = 2; existsSync(path); suffix += 1) path = join(root, `${folder}-${suffix}`);
  return path;
}
