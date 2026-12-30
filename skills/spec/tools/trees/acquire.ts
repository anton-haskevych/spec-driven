import { originTip } from "../core/local-commits";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AsyncRunner } from "../core/run";
import { gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";
import { pinBranch } from "../publish/snapshot";
import { loadWorkspaces } from "../workspaces/list";
import { standingOf, unread, type Freshness } from "./freshness";
import type { TreeName } from "./naming";

export interface AddedTree {
  kind: "reused-branch" | "took-over" | "created";
  path: string;
  // Why the fetch failed when the branch comes from the last fetched origin.
  offline?: string;
  // Set when the kept local branch lacks published commits, or nobody can say.
  freshness?: Freshness;
}

// No tree has the branch yet: cut it from origin/<base>, freshly fetched. Never from local HEAD, never through the
// WorktreeCreate hook. `base` is the group's layout base: the default branch, or feat/<spec> for a lane.
export async function addTree(git: Git, name: TreeName, root: string, options: {
  cwd: string; runner: AsyncRunner; base: string; fetchTimeoutMs: number; beforeAdd: () => string | undefined;
}): Promise<Result<AddedTree>> {
  const { base, fetchTimeoutMs, beforeAdd } = options;
  const run = async (args: string[], timeoutMs = fetchTimeoutMs): Promise<Result<string>> => {
    const result = await options.runner.run(["git", ...args], { cwd: options.cwd, timeoutMs });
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
  const published = await pinBranch(git, name.branch, run);
  if (git.run(["show-ref", "--verify", "--quiet", `refs/heads/${name.branch}`]).code === 0) {
    const freshness = published.ok ? catchUp(git, name.branch, published.value) : published.absent ? undefined : unread(name.branch, published.reason);
    return add([path, name.branch], { kind: "reused-branch", path, ...(freshness && { freshness }) });
  }
  // Work may be published there, so only origin's own "no such branch" allows a new one.
  if (published.ok || (originTip(git, name.branch).ok && !published.absent))
    return add(["--track", "-b", name.branch, path, `origin/${name.branch}`], { kind: "took-over", path, ...(!published.ok && { offline: published.reason }) });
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
// No folder has it open, so the ref itself can move.
function catchUp(git: Git, branch: string, published: string): Freshness | undefined {
  const standing = standingOf(git, "refs/heads/" + branch, published);
  if (standing.kind === "current") return undefined;
  if (standing.kind !== "behind" || standing.merge) return standing;
  const moved = git.out(["branch", "-q", "-f", branch, published]);
  return moved.ok ? undefined : { ...standing, why: moved.reason };
}

function freeFolder(root: string, folder: string): string {
  let path = join(root, folder);
  for (let suffix = 2; existsSync(path); suffix += 1) path = join(root, `${folder}-${suffix}`);
  return path;
}
