import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AsyncRunner } from "../core/run";
import { gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";
import { originTip, pinBranch } from "../publish/snapshot";
import type { TreeName } from "./naming";

export interface AddedTree {
  kind: "reused-branch" | "took-over" | "created";
  path: string;
  // Why the fetch failed when a new branch was cut from the last fetched origin.
  offline?: string;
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
  const path = freeFolder(root, name.folder);
  if (git.run(["show-ref", "--verify", "--quiet", `refs/heads/${name.branch}`]).code === 0) {
    return add([path, name.branch], { kind: "reused-branch", path });
  }
  if ((await run(["fetch", "-q", "--no-write-fetch-head", "origin", name.branch])).ok) {
    return add(["--track", "-b", name.branch, path, `origin/${name.branch}`], { kind: "took-over", path });
  }
  const pinned = await pinBranch(git, base, run);
  const tip = pinned.ok ? pinned : originTip(git, base);
  if (!tip.ok || !tip.value) return { ok: false, reason: `no origin/${base} to branch from` };
  const created: AddedTree = { kind: "created", path, ...(pinned.ok ? {} : { offline: pinned.reason }) };
  return add(["-b", name.branch, path, tip.value], created);
}

function freeFolder(root: string, folder: string): string {
  let path = join(root, folder);
  for (let suffix = 2; existsSync(path); suffix += 1) path = join(root, `${folder}-${suffix}`);
  return path;
}
