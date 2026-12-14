import { realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../core/commit";
import { gitAt, gitCommonDir, type Git } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import type { SpecState } from "../core/spec-state";
import { baseProject } from "../mainline/load";
import { readPlans } from "../plan/read-plans";
import { gitRecordReadPort } from "../record/read";
import { sameSession, sessionKey } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { writerSessionRefusal } from "../runtime/writer-state";
import { stableCheckout } from "../trees/managed-effects";
import { verifyTreeState, type ManagedTarget, type ManagedTreeDeps, type ManagedTreeObservation } from "../trees/managed-state";
import { PLACE_FETCH_TIMEOUT_MS } from "../trees/place";
import { verifiedIndexForRemoval } from "../trees/uncommitted";
import { withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import { loadProtectedWorkspaces } from "../workspaces/list";
import { ownerOf } from "../workspaces/owner";
import { interactiveRequest, type InteractiveRequest, type InteractiveTarget, type LaunchEvidence } from "./interactive";
import { planInteractivePr, type InteractivePrEvidence, type PrContinuation } from "./interactive-pr";
import { launchLayout } from "./published";
import { checkoutPath } from "./request";

export interface ManagedLaunchObservation extends ManagedTreeObservation {
  approvedPr?: { choice: PrContinuation; evidence: Omit<InteractivePrEvidence, "launch"> };
}

export type VerifyManagedReuse = (
  projectDir: string, target: ManagedTarget & { recordHead: string | null }, deps: ManagedTreeDeps, verifyLease: VerifyLease,
) => Promise<Result<ManagedLaunchObservation>>;

interface LaunchDeps {
  workspace: ManagedTreeDeps;
  verifyManagedReuse: VerifyManagedReuse;
  inspectInstallation(): Result<LaunchEvidence["installation"]>;
}

type Planner<T> = (request: InteractiveRequest, evidence: LaunchEvidence) => Result<T>;
type Consumer<T> = (request: InteractiveRequest, evidence: LaunchEvidence, verify: VerifyLease) => Result<T> | Promise<Result<T>>;

export function planManagedLaunch<T>(
  projectDir: string, request: InteractiveRequest, assignment: ManagedTarget, deps: LaunchDeps & { plan: Planner<T> },
): Promise<Result<T>> {
  return withManagedLaunch(projectDir, request, assignment, { ...deps, consume: deps.plan });
}

function validAssignment(input: InteractiveRequest, target: ManagedTarget): boolean {
  return checkoutPath(input.cwd) && checkoutPath(target.path) && fullCommit(target.base.head)
    && fullCommit(input.commit) && input.commit === target.head;
}

export async function withManagedLaunch<T>(
  projectDir: string, request: InteractiveRequest, assignment: ManagedTarget, deps: LaunchDeps & { consume: Consumer<T> },
): Promise<Result<T>> {
  const target = { ...assignment, base: { ...assignment.base } };
  const input = { ...request, args: [...request.args], source: { ...request.source } };
  const parsed = interactiveRequest(input);
  if (!parsed.ok) return parsed;
  if (!validAssignment(input, target)) return { ok: false, reason: "invalid launch assignment" };
  return withWorkspaceLease(projectDir, deps.workspace.runner, async (verifyLease) => {
    try {
      const { spec, phase, mode } = parsed.value;
      const selection = mode === "babysit" ? { group: phase } : phase;
      const git = gitAt(projectDir, deps.workspace.runner);
      const base = await baseProject(git, target.base.head);
      if (!base.ok) return base;
      const held = verifyLease();
      if (!held.ok) return held;
      const pinned = publishedPlans(git, target);
      if (!pinned.ok) return pinned;
      const { recordHead, plans } = pinned.value;
      const published = launchLayout(base.value.dir, plans, spec, selection);
      if (!published.ok) return published;
      const fresh = await deps.verifyManagedReuse(projectDir, { ...target, recordHead }, deps.workspace, verifyLease);
      if (!fresh.ok) return fresh;
      const observed = fresh.value.baseStates.get(spec);
      if (!observed?.hasProgress || !isDeepStrictEqual(grouping(observed), grouping(published.value.state)))
        return { ok: false, reason: "workspace claims and published phase grouping disagree" };
      const installation = deps.inspectInstallation();
      if (!installation.ok) return installation;
      if (realpathSync(input.cwd) !== target.path || realpathSync(target.path) !== target.path)
        return { ok: false, reason: "launch checkout changed" };
      const checkout = launchLayout(target.path, plans, spec, selection);
      if (!checkout.ok) return checkout;
      if (mode === "babysit") {
        const ref = "refs/heads/" + target.branch;
        const remote = git.run(["ls-remote", "--refs", "origin", ref], { timeoutMs: PLACE_FETCH_TIMEOUT_MS });
        if (remote.code || remote.stderr || remote.stdout !== target.head + "\t" + ref + "\n")
          return { ok: false, reason: "PR branch is no longer published at this exact head" };
      }
      const writer = deps.workspace.verifyWriter(verifyLease);
      if (!writer.ok) return writer;
      const clean = cleanCheckout(gitAt(target.path, deps.workspace.runner));
      const inventory = verifyTreeState(projectDir, target, fresh.value, { deps: deps.workspace, creating: false });
      if (!inventory.ok) return inventory;
      const current = verifyLease();
      if (!current.ok) return current;
      const launch: LaunchEvidence = {
        published: published.value.layout, checkout: checkout.value.layout, installation: installation.value,
        placement: { kind: "found", branch: target.branch, path: target.path }, clean,
        snapshot: fresh.value.snapshot, worktrees: inventory.value,
      };
      if (mode === "babysit") {
        const approved = fresh.value.approvedPr;
        if (!approved) return { ok: false, reason: "need an approved interactive PR continuation" };
        const plan = planInteractivePr(approved.choice, { ...approved.evidence, launch });
        if (!plan.ok) return plan;
        if (!isDeepStrictEqual(plan.value.assignment, target) || !isDeepStrictEqual(plan.value.request, input))
          return { ok: false, reason: "approved PR or hold changed" };
        launch.babysit = plan.value;
      }
      return await deps.consume({ ...input, cwd: target.path }, launch, verifyLease);
    } catch {
      return { ok: false, reason: "cannot verify managed launch evidence" };
    }
  });
}

export interface DeliveryWorkspace extends ManagedTreeDeps {
  bindReservation?(attempt: { id: string; target: InteractiveTarget }): boolean;
  refreshDelivery?(root: SessionRef): ReturnType<ManagedTreeDeps["refreshSessions"]>;
}

export async function verifyDeliveryWorkspace(
  projectDir: string, cwd: string, root: SessionRef, workspace: DeliveryWorkspace,
): Promise<boolean> {
  const fresh = await (workspace.refreshDelivery ? workspace.refreshDelivery(root) : workspace.refreshSessions());
  if (!fresh.ok) return false;
  const { snapshot, startDirs } = fresh.value;
  const { own, sources, runner } = workspace;
  if (writerSessionRefusal(gitAt(projectDir, runner), { projectDir, snapshot, own, sources, rollback: false })) return false;

  for (const session of snapshot.sessions) {
    const start = startDirs.get(sessionKey(session.ref));
    if (start === undefined || (start !== null && !isAbsolute(start))) return false;
    const initial = start === null ? null : realpathSync(start);
    if (sameSession(session.ref, root)) {
      if (session.cwd !== cwd || (initial !== null && initial !== cwd) || session.status !== "idle"
        || session.attention || session.parent || session.continuation) return false;
    } else if (ownerOf(realpathSync(session.cwd), [cwd]) || (initial && ownerOf(initial, [cwd]))) return false;
  }
  return true;
}

type Checkout = Pick<InteractiveTarget, "cwd" | "commit" | "branch">;

export function currentCheckout(projectDir: string, target: InteractiveTarget, runner: Runner): boolean {
  return matchesCheckout(projectDir, target, runner, "linked");
}

// A published plan is reviewed in the author's original, separate repository.
// This is not a linked checkout allocated for an interactive execution.
export function currentReviewCheckout(target: Checkout, runner: Runner): boolean {
  return matchesCheckout(target.cwd, target, runner, "main");
}

function matchesCheckout(projectDir: string, target: Checkout, runner: Runner, kind: "main" | "linked"): boolean {
  const { cwd, branch, commit } = target;
  const git = gitAt(cwd, runner);
  const common = gitCommonDir(gitAt(projectDir, runner));
  const actual = gitCommonDir(git);
  if (!common.ok || !actual.ok || common.value !== actual.value || !cleanCheckout(git)) return false;
  const trees = loadProtectedWorkspaces(git);
  if (!trees.ok) return false;
  const matches = trees.value.filter(tree => tree.path === cwd || tree.branch === branch);
  const [tree] = matches;
  return matches.length === 1 && !!tree && tree.path === cwd && tree.branch === branch && tree.head === commit
    && !tree.locked && !tree.prunable && tree.isMain === (kind === "main") && stableCheckout(tree, realpathSync(common.value), runner);
}

function cleanCheckout(git: Git): boolean {
  if (!verifiedIndexForRemoval(git)) return false;
  const status = git.run(["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false",
    "status", "--porcelain", "-z", "--untracked-files=normal", "--ignore-submodules=none"]);
  return status.code === 0 && !status.stderr && !status.stdout;
}

function publishedPlans(git: Git, target: ManagedTarget) {
  const failure = { ok: false, reason: "current published plan required for launch" } as const;
  const origin = git.run(["remote", "get-url", "--all", "origin"]);
  if (!target.base.url || target.base.url.includes("\n") || origin.code || origin.stderr || origin.stdout !== target.base.url + "\n")
    return failure;
  const read = gitRecordReadPort(git, PLACE_FETCH_TIMEOUT_MS);
  if (!read) return failure;
  const plans = readPlans(git, { fetch: true, now: new Date(), read });
  const { record, pending } = plans;
  if (pending || record.kind === "newer" || (record.kind === "none" && record.problem !== undefined)) return failure;
  if (record.kind === "read" && (!record.live || record.view.tip.kind !== "at" || !fullCommit(record.view.tip.sha))) return failure;
  const recordHead = record.kind === "read" && record.view.tip.kind === "at" ? record.view.tip.sha : null;
  return { ok: true, value: { plans, recordHead } } as const;
}

function grouping(state: SpecState) {
  return state.phases.map(({ id, code, done, pointer, edges }) => ({ id, code, done, pointer, pr: edges.pr }));
}
