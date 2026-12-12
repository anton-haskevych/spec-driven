import { lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RemoteClaimDocument } from "../claims/remote-documents";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import { gitAt, gitCommonDir, type Git } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import type { Workspace } from "../workspaces/list";
import { observeTrees, verifyTreeState, type ManagedTarget, type ManagedTreeDeps } from "./managed-state";
import { PLACE_FETCH_TIMEOUT_MS } from "./place";
import { carriesOwnWork, placementRoot, type PruneOutcome } from "./prune";
import type { PruneCandidate } from "./prune-rules";
import { hasUncommittedChanges } from "./uncommitted";

type Action = "create" | "reuse" | "remove" | "delete-branch";

function sameOrigin(git: Git, expected: string): boolean {
  const url = git.run(["remote", "get-url", "--all", "origin"]);
  return !!expected && !expected.includes("\n") && url.code === 0 && !url.stderr && url.stdout === expected + "\n";
}

function verifiedOrigin(git: Git, target: ManagedTarget, action: Action, claims?: readonly RemoteClaimDocument[]): boolean {
  const { base, branch, head } = target;
  if (!sameOrigin(git, base.url) || branch === base.branch) return false;
  if (![base.head, head].every((oid) => /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid)) || !git.out(["check-ref-format", "--branch", branch]).ok) return false;
  const ref = "refs/heads/" + branch;
  const patterns = claims ? [CLAIM_REFS + "/*"] : [];
  const remote = git.run(["ls-remote", "--symref", "origin", "HEAD", ref, ...patterns], { timeoutMs: PLACE_FETCH_TIMEOUT_MS });
  if (remote.code !== 0 || remote.stderr || (action === "create" && head !== base.head)) return false;
  const rows = remote.stdout.split("\n");
  const expected = ["ref: refs/heads/" + base.branch + "\tHEAD", base.head + "\tHEAD"];
  if (action !== "create" && rows.includes(head + "\t" + ref)) expected.push(head + "\t" + ref);
  for (const { document: { claim }, sha } of claims ?? []) expected.push(sha + "\t" + claimRef(claim.spec, claim.phase));
  if (rows.pop() !== "" || rows.length !== expected.length) return false;
  rows.sort();
  return expected.sort().every((row, index) => row === rows[index]);
}

const IN_PROGRESS = ["rebase-apply", "rebase-merge", "BISECT_START", "BISECT_LOG", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer"];

function stableCheckout(tree: Workspace, common: string, runner: Runner): boolean {
  const git = gitAt(tree.path, runner);
  const dir = git.out(["rev-parse", "--absolute-git-dir"]);
  const root = git.out(["rev-parse", "--show-toplevel"]);
  const repo = gitCommonDir(git);
  return !tree.detached && dir.ok && root.ok && root.value === tree.path && repo.ok && realpathSync(repo.value) === common
    && !IN_PROGRESS.some((name) => lstatSync(join(dir.value, name), { throwIfNoEntry: false }));
}

function directBranch(git: Git, target: ManagedTarget): boolean {
  const ref = "refs/heads/" + target.branch;
  const tip = git.out(["rev-parse", "--verify", ref]);
  return tip.ok && tip.value === target.head && git.run(["symbolic-ref", "-q", ref]).code === 1;
}

function unconfiguredBranch(git: Git, branch: string): boolean {
  const config = git.run(["config", "--null", "--name-only", "--get-regexp", "^branch\\."]);
  if (config.stderr) return false;
  if (config.code === 1) return !config.stdout;
  return config.code === 0 && config.stdout.endsWith("\0")
    && !config.stdout.split("\0").some((name) => name.startsWith("branch." + branch + "."));
}

function verifiedCleanForRemoval(tree: Git): boolean {
  const index = tree.run(["--no-optional-locks", "ls-files", "--cached", "-v", "-z"]);
  if (index.code !== 0 || index.stderr) return false;
  const entries = index.stdout.split("\0");
  // Lowercase tags can hide assume-unchanged edits. S marks skip-worktree.
  if (entries.pop() !== "" || entries.some((entry) => !entry.startsWith("H ") || entry.length <= 2)) return false;
  const status = tree.run(["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false",
    "status", "--porcelain", "-z", "--ignored=matching", "--untracked-files=all", "--ignore-submodules=none"]);
  return status.code === 0 && !status.stderr && !status.stdout;
}

function targetRefusal(
  git: Git, target: ManagedTarget, trees: readonly Workspace[], context: { deps: ManagedTreeDeps; action: Action },
): string | undefined {
  const { deps, action } = context;
  const { path, branch, head } = target;
  const root = placementRoot(git, deps.home);
  if (!root || dirname(path) !== root || realpathSync(root) !== root) return "placement root changed";
  const common = gitCommonDir(git);
  if (!common.ok || !trees.every((tree) => stableCheckout(tree, realpathSync(common.value), deps.runner)))
    return "checkout unavailable or Git operation in progress";
  const matching = trees.filter((tree) => tree.path === path || tree.branch === branch);
  if (action === "create" || action === "delete-branch") {
    if (matching.length || lstatSync(path, { throwIfNoEntry: false })) return "workspace or branch in use";
    if (!unconfiguredBranch(git, branch)) return "branch configuration requires review";
    if (action === "create") {
      if (git.run(["show-ref", "--verify", "--quiet", "refs/heads/" + branch]).code !== 1) return "local branch may exist";
      return;
    }
  } else {
    const tree = matching[0];
    if (matching.length !== 1 || !tree || tree.isMain || tree.locked || tree.branch !== branch || tree.path !== path || tree.head !== head)
      return "worktree changed since preview";
    if (action === "remove") {
      const checkout = gitAt(path, deps.runner);
      if (!carriesOwnWork(checkout, tree)) return "no verified work on branch";
      if (!verifiedCleanForRemoval(checkout)) return "workspace dirty, ignored files present or index unverifiable";
    } else if (hasUncommittedChanges(path, deps.runner)) return "workspace dirty or unavailable";
  }
  if (!directBranch(git, target)) return "branch changed since preview";
}

async function changeTree(
  projectDir: string, target: ManagedTarget, deps: ManagedTreeDeps, step: { action: Action; verifyLease: VerifyLease },
): Promise<Result<string>> {
  const { action, verifyLease } = step;
  const git = gitAt(projectDir, deps.runner);
  try {
    if (!isAbsolute(target.path) || resolve(target.path) !== target.path) return { ok: false, reason: "invalid workspace path" };
    const observation = await observeTrees(deps, verifyLease);
    if (!observation.ok) return observation;
    const scanned = verifyTreeState(projectDir, target, observation.value, deps);
    if (!scanned.ok) return scanned;
    if (!verifiedOrigin(git, target, action)) return { ok: false, reason: "cannot verify current origin" };
    const fresh = await observeTrees(deps, verifyLease);
    if (!fresh.ok) return fresh;
    if (!isDeepStrictEqual(fresh.value.worktrees, scanned.value)) return { ok: false, reason: "workspace changed during observation" };
    if ((action === "remove" || action === "delete-branch") &&
      !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", target.head, target.base.head]).ok)
      return { ok: false, reason: "merge not verified" };
    if (!fresh.value.remoteDocuments || !verifiedOrigin(git, target, action, fresh.value.remoteDocuments))
      return { ok: false, reason: "origin claims changed or base unavailable" };
    const refusal = targetRefusal(git, target, scanned.value, { deps, action });
    if (refusal) return { ok: false, reason: refusal };
    const trees = verifyTreeState(projectDir, target, fresh.value, deps);
    if (!trees.ok) return trees;
    if (!sameOrigin(git, target.base.url)) return { ok: false, reason: "origin changed during verification" };
    const held = verifyLease();
    if (!held.ok) return held;
    const { path, branch, head } = target;
    switch (action) {
      case "reuse": return { ok: true, value: path };
      case "create": return git.out(["worktree", "add", "-q", "-b", branch, path, head]);
      case "remove": return git.out(["worktree", "remove", path]);
      case "delete-branch": return git.out(["update-ref", "--no-deref", "-d", "refs/heads/" + branch, head]);
    }
  } catch {
    return { ok: false, reason: "cannot verify managed workspace change" };
  }
}

export async function managedPlace(
  projectDir: string, request: ManagedTarget & { action: "create" | "reuse" }, deps: ManagedTreeDeps,
): Promise<Result<string>> {
  const target = { ...request, base: { ...request.base } };
  if (target.action !== "create" && target.action !== "reuse") return { ok: false, reason: "invalid placement action" };
  return withWorkspaceLease(projectDir, deps.runner, async (verifyLease) => {
    const result = await changeTree(projectDir, target, deps, { action: target.action, verifyLease });
    return result.ok ? { ok: true, value: target.path } : result;
  });
}

export function managedPrune(
  projectDir: string, preview: PruneCandidate & ManagedTarget, deps: ManagedTreeDeps,
): Promise<Result<PruneOutcome>> {
  const candidate = { ...preview, base: { ...preview.base } };
  return withWorkspaceLease(projectDir, deps.runner, async (verifyLease) => {
    const { path, branch } = candidate;
    const removed = await changeTree(projectDir, candidate, deps, { action: "remove", verifyLease });
    if (!removed.ok) return removed;
    const deleted = await changeTree(projectDir, candidate, deps, { action: "delete-branch", verifyLease });
    return { ok: true, value: { path, branch, ...(deleted.ok ? {} : { branchKept: deleted.reason, protected: true }) } };
  });
}
