import { lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RemoteClaimDocument } from "../claims/remote-documents";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import { fullCommit } from "../core/commit";
import { gitAt, gitCommonDir, stateDir, type Git } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { verifyNoPendingLaunch } from "../launch/managed-terminal-state";
import { RECORD_REF } from "../record/layout";
import { withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import type { Workspace } from "../workspaces/list";
import { branchAvailable, directBranch, usesBranch } from "./managed-branch";
import { observeTrees, refreshTreeSessions, verifyTreeState, type ManagedTarget, type ManagedTreeDeps, type ManagedTreeObservation } from "./managed-state";
import { PLACE_FETCH_TIMEOUT_MS } from "./place";
import { carriesOwnWork, placementRoot, type PruneOutcome } from "./prune";
import type { PruneCandidate } from "./prune-rules";
import { hasUncommittedChanges, verifiedIndexForRemoval } from "./uncommitted";

type Action = "create" | "reuse" | "remove" | "delete-branch";
type CheckPath = (path: string) => Result<true>;

function sameOrigin(git: Git, expected: string): boolean {
  const url = git.run(["remote", "get-url", "--all", "origin"]);
  return !!expected && !expected.includes("\n") && url.code === 0 && !url.stderr && url.stdout === expected + "\n";
}

function verifiedOrigin(
  git: Git, target: ManagedTarget, action: Action,
  { claims, recordHead }: { claims?: readonly RemoteClaimDocument[]; recordHead?: string | null } = {},
): boolean {
  const { base, branch, head } = target;
  if (!sameOrigin(git, base.url) || branch === base.branch) return false;
  if (![base.head, head].every(fullCommit) || !git.out(["check-ref-format", "--branch", branch]).ok) return false;
  const ref = "refs/heads/" + branch;
  const patterns = claims ? [CLAIM_REFS + "/*"] : [];
  if (recordHead !== undefined) patterns.push(RECORD_REF);
  const remote = git.run(["ls-remote", "--symref", "origin", "HEAD", ref, ...patterns], { timeoutMs: PLACE_FETCH_TIMEOUT_MS });
  if (remote.code !== 0 || remote.stderr || (action === "create" && head !== base.head)) return false;
  const rows = remote.stdout.split("\n");
  const expected = ["ref: refs/heads/" + base.branch + "\tHEAD", base.head + "\tHEAD"];
  if (recordHead != null) expected.push(recordHead + "\t" + RECORD_REF);
  if (action !== "create" && rows.includes(head + "\t" + ref)) expected.push(head + "\t" + ref);
  for (const { document: { claim }, sha } of claims ?? []) expected.push(sha + "\t" + claimRef(claim.spec, claim.phase));
  if (rows.pop() !== "" || rows.length !== expected.length) return false;
  rows.sort();
  return expected.sort().every((row, index) => row === rows[index]);
}

const IN_PROGRESS = ["rebase-apply", "rebase-merge", "BISECT_START", "BISECT_LOG", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer"];

export function stableCheckout(tree: Workspace, common: string, runner: Runner): boolean {
  const git = gitAt(tree.path, runner);
  const dir = git.out(["rev-parse", "--absolute-git-dir"]);
  const root = git.out(["rev-parse", "--show-toplevel"]);
  const repo = gitCommonDir(git);
  return !tree.detached && dir.ok && root.ok && root.value === tree.path && repo.ok && realpathSync(repo.value) === common
    && !IN_PROGRESS.some((name) => lstatSync(join(dir.value, name), { throwIfNoEntry: false }));
}

function unconfiguredBranch(git: Git, branch: string): boolean {
  const config = git.run(["config", "--null", "--name-only", "--get-regexp", "^branch\\."]);
  if (config.stderr) return false;
  if (config.code === 1) return !config.stdout;
  return config.code === 0 && config.stdout.endsWith("\0")
    && !config.stdout.split("\0").some((name) => name.startsWith("branch." + branch + "."));
}

function verifiedCleanForRemoval(tree: Git): boolean {
  if (!verifiedIndexForRemoval(tree)) return false;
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
  const usesTarget = usesBranch(common.value, branch);
  const matching = trees.filter((tree) => tree.path === path || usesTarget(tree));
  if (action === "create" || action === "delete-branch") {
    if (matching.length || lstatSync(path, { throwIfNoEntry: false })) return "workspace or branch in use";
    if (!unconfiguredBranch(git, branch)) return "branch configuration requires review";
    if (action === "create") {
      if (!branchAvailable(git, branch)) return "local branch may exist";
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
  if (!directBranch(git, target, common.value)) return "branch changed or ambiguous since preview";
}

async function withVerifiedTree<T>(
  projectDir: string, target: ManagedTarget,
  step: { deps: ManagedTreeDeps; action: Action; verifyLease: VerifyLease; recordHead?: string | null },
  apply: (git: Git, fresh: ManagedTreeObservation, checkPath: CheckPath) => Result<T>,
): Promise<Result<T>> {
  const { deps, action, verifyLease } = step;
  const git = gitAt(projectDir, deps.runner);
  try {
    if (!isAbsolute(target.path) || resolve(target.path) !== target.path) return { ok: false, reason: "invalid workspace path" };
    const observation = await observeTrees(deps, verifyLease);
    if (!observation.ok) return observation;
    const check = { deps, creating: action === "create" };
    const scanned = verifyTreeState(projectDir, target, observation.value, check);
    if (!scanned.ok) return scanned;
    if (!verifiedOrigin(git, target, action)) return { ok: false, reason: "cannot verify current origin" };
    const fresh = await observeTrees(deps, verifyLease);
    if (!fresh.ok) return fresh;
    if (!isDeepStrictEqual(fresh.value.worktrees, scanned.value)) return { ok: false, reason: "workspace changed during observation" };
    if ((action === "remove" || action === "delete-branch") &&
      !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", target.head, target.base.head]).ok)
      return { ok: false, reason: "merge not verified" };
    if (!fresh.value.remoteDocuments || !verifiedOrigin(git, target, action, { claims: fresh.value.remoteDocuments, recordHead: step.recordHead })) {
      const reason = step.recordHead === undefined ? "origin claims changed or base unavailable" : "cannot verify origin claims, branch or record";
      return { ok: false, reason };
    }
    const current = await refreshTreeSessions(projectDir, target, fresh.value, check);
    if (!current.ok) return current;
    const checkPath: CheckPath = (path) => {
      if (!isAbsolute(path) || resolve(path) !== path) return { ok: false, reason: "invalid workspace path" };
      const candidate = { ...target, path };
      const refusal = targetRefusal(git, candidate, scanned.value, { deps, action });
      if (refusal) return { ok: false, reason: refusal };
      const trees = verifyTreeState(projectDir, candidate, current.value, check);
      if (!trees.ok) return trees;
      if (!sameOrigin(git, target.base.url)) return { ok: false, reason: "origin changed during verification" };
      const writer = deps.verifyWriter(verifyLease);
      if (!writer.ok) return writer;
      const state = stateDir(git);
      if (!state.ok) return state;
      const available = verifyNoPendingLaunch(state.value, candidate);
      return available.ok ? verifyLease() : available;
    };
    const verified = checkPath(target.path);
    return verified.ok ? apply(git, current.value, checkPath) : verified;
  } catch {
    return { ok: false, reason: "cannot verify managed workspace change" };
  }
}

export async function verifyManagedReuse(
  projectDir: string, target: ManagedTarget & { recordHead: string | null }, deps: ManagedTreeDeps, verifyLease: VerifyLease,
): Promise<Result<ManagedTreeObservation>> {
  const pinned = { ...target, base: { ...target.base } };
  const { recordHead } = pinned;
  if (recordHead !== null && (typeof recordHead !== "string" || !fullCommit(recordHead)))
    return { ok: false, reason: "invalid record head" };
  return withVerifiedTree(projectDir, pinned, { deps, action: "reuse", verifyLease, recordHead },
    (_, fresh) => ({ ok: true, value: fresh }));
}

export async function managedPlace(
  projectDir: string, request: ManagedTarget & { action: "create" | "reuse" }, deps: ManagedTreeDeps,
  reserve?: (stage: string, checkPath: CheckPath) => Result<{ path: string; current(): boolean; record(): Result<true> }>,
): Promise<Result<string>> {
  const target = { ...request, base: { ...request.base } };
  if (target.action !== "create" && target.action !== "reuse") return { ok: false, reason: "invalid placement action" };
  const { action, branch, head } = target;
  return withWorkspaceLease(projectDir, deps.runner, (verifyLease) =>
    withVerifiedTree(projectDir, target, { deps, action, verifyLease }, (git, _, checkPath) => {
      if (action === "reuse") return { ok: true, value: target.path };
      let approved: string | undefined;
      const reservation = reserve?.(target.path, (candidate) => {
        const checked = checkPath(candidate);
        approved = checked.ok ? candidate : undefined;
        return checked;
      });
      if (reservation && !reservation.ok) return reservation;
      const path = reservation?.value.path ?? target.path;
      if (reservation) {
        const held = verifyLease();
        if (!held.ok) return held;
        if (approved !== path || !reservation.value.current()) return { ok: false, reason: "reserved workspace changed" };
      }
      const added = git.out(["worktree", "add", "-q", "-b", branch, path, head]);
      if (!added.ok) return added;
      if (reservation) {
        const held = verifyLease();
        if (!held.ok) return held;
        const recorded = reservation.value.record();
        if (!recorded.ok) return recorded;
      }
      return { ok: true, value: path };
    }));
}

export function managedPrune(
  projectDir: string, preview: PruneCandidate & ManagedTarget, deps: ManagedTreeDeps,
  didRemove?: () => void,
): Promise<Result<PruneOutcome>> {
  const candidate = { ...preview, base: { ...preview.base } };
  return withWorkspaceLease(projectDir, deps.runner, async (verifyLease) => {
    const { path, branch } = candidate;
    const removed = await withVerifiedTree(projectDir, candidate, { deps, action: "remove", verifyLease },
      (git) => git.out(["worktree", "remove", path]));
    if (!removed.ok) return removed;
    didRemove?.();
    const deleted = await withVerifiedTree(projectDir, candidate, { deps, action: "delete-branch", verifyLease },
      (git) => git.out(["update-ref", "--no-deref", "-d", "refs/heads/" + branch, candidate.head]));
    return { ok: true, value: { path, branch, ...(deleted.ok ? {} : { branchKept: deleted.reason, protected: true }) } };
  });
}
