import { lstatSync, readdirSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { BaseRef } from "../board/inputs";
import type { StoredSessionClaim } from "../claims/document";
import { readClaimDocuments } from "../claims/read-documents";
import type { StoredRuntimeClaimPlan } from "../claims/read-stored-runtime";
import { prClaimGroup } from "../claims/pr-claim";
import { claimsDir } from "../claims/store";
import { gitAt } from "../core/git";
import { openPark } from "../core/park";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { DEFAULT_PR_GROUP, prBranch } from "../plan/docs/pr-doc";
import { sameSession, sessionKey, sourceKey } from "../runtime/identity";
import type { ClaudeSource, SessionRef, SourceRef } from "../runtime/sessions";
import type { VerifyLease } from "../workspaces/coordination";
import { loadProtectedWorkspaces, type Workspace } from "../workspaces/list";
import { specOfBranch } from "./naming";

export interface ManagedTreeObservation extends StoredRuntimeClaimPlan {
  currentPath: string;
  base: BaseRef;
  // A null value proves absence. A missing sessionKey means unknown.
  startDirs: ReadonlyMap<string, string | null>;
}

export interface ManagedTreeDeps {
  runner: Runner;
  home: string;
  own: SessionRef;
  sources: readonly SourceRef[];
  legacySource?: ClaudeSource;
  verifyWriter(verifyLease: VerifyLease): Result<true>;
  read(): Promise<Result<ManagedTreeObservation>>;
  refreshSessions(): Promise<Result<Pick<ManagedTreeObservation, "snapshot" | "startDirs">>>;
}

export interface ManagedTarget {
  path: string;
  branch: string;
  head: string;
  base: { url: string; branch: string; head: string };
}

function verifiedCoverage(plan: ManagedTreeObservation, deps: ManagedTreeDeps): boolean {
  const { coverage, sessions } = plan.snapshot;
  const sources = new Set(deps.sources.map(sourceKey));
  if (!sources.size || sources.size !== deps.sources.length || sources.size !== coverage.length) return false;
  const states = new Map(coverage.map((c) => [sourceKey(c.source), c.state]));
  if (states.size !== sources.size || [...sources].some((source) => !["complete", "verified-absent"].includes(states.get(source) ?? ""))) return false;
  return sessions.every((s) => states.get(sourceKey(s.ref.source)) === "complete")
    && new Set(sessions.map((s) => sessionKey(s.ref))).size === sessions.length
    && plan.documents.every(({ claim }) => sources.has(sourceKey(claim.ref.source)));
}

function directory(path: string): string {
  if (!isAbsolute(path) || !statSync(path).isDirectory()) throw Error("invalid directory");
  return realpathSync.native(path);
}

function inside(path: string, tree: string): boolean {
  return path === tree || path.startsWith(tree + sep);
}

interface TreeCheck {
  deps: ManagedTreeDeps;
  creating: boolean;
}

function sessionRefusal(projectDir: string, target: ManagedTarget, plan: ManagedTreeObservation, { deps, creating }: TreeCheck): string | undefined {
  if (!verifiedCoverage(plan, deps)) return "incomplete workspace session coverage";
  let observed = false;
  let missingStart = false;
  for (const { ref, cwd } of plan.snapshot.sessions) {
    const current = directory(cwd);
    if (sameSession(ref, deps.own)) observed = current === directory(projectDir);
    const start = plan.startDirs.get(sessionKey(ref));
    if (start === undefined) missingStart = true;
    if (inside(current, target.path) || (start != null && inside(directory(start), target.path))) return "session occupies this workspace";
  }
  if (!observed) return "initiating workspace session changed";
  if (missingStart && (!creating || lstatSync(target.path, { throwIfNoEntry: false }))) return "session start directory unknown";
}

function holdsBranch(claim: StoredSessionClaim, branch: string, plan: StoredRuntimeClaimPlan): boolean {
  if (claim.branch === branch) return true;
  const phase = plan.baseStates.get(claim.spec)?.phases.find((p) => p.id === claim.phase);
  const group = prClaimGroup(claim.phase) ?? phase?.edges.pr;
  if (!phase && !group) return specOfBranch(branch) === claim.spec;
  return prBranch(claim.spec, group ?? DEFAULT_PR_GROUP) === branch;
}

export async function refreshTreeSessions(
  projectDir: string, target: ManagedTarget, plan: ManagedTreeObservation, check: TreeCheck,
): Promise<Result<ManagedTreeObservation>> {
  const refusal = sessionRefusal(projectDir, target, plan, check);
  if (refusal) return { ok: false, reason: refusal };
  const current = await check.deps.refreshSessions();
  if (!current.ok) return current;
  const { snapshot, startDirs } = current.value;
  return { ok: true, value: { ...plan, snapshot, startDirs } };
}

function claimRefusal(target: ManagedTarget, plan: ManagedTreeObservation): string | undefined {
  if (!plan.remoteDocuments) return "origin claims unavailable";
  for (const { document: { claim } } of plan.remoteDocuments) {
    if (claim.workspace === target.path || holdsBranch(claim, target.branch, plan)) return "origin claim holds this work";
  }
  for (const { claim } of plan.documents) {
    if (claim.workspace === target.path || holdsBranch(claim, target.branch, plan) || inside(directory(claim.workspace), target.path))
      return "local claim holds this work";
  }
  const spec = specOfBranch(target.branch);
  const state = spec ? plan.baseStates.get(spec) : undefined;
  if (!state?.hasProgress || !state.inFlight) return "cannot verify parked work";
  if (state.inFlight.some((note) => openPark(note.text))) return "parked work";
}

export function verifyTreeState(
  projectDir: string, target: ManagedTarget, plan: ManagedTreeObservation, check: TreeCheck,
): Result<Workspace[]> {
  const { deps } = check;
  const git = gitAt(projectDir, deps.runner);
  try {
    const { base } = plan;
    if (plan.currentPath !== directory(projectDir) || base.fetch === "local" || !base.fetch.ok
      || base.branch !== target.base.branch || base.sha !== target.base.head)
      return { ok: false, reason: "fresh workspace and base evidence required" };
    const refusal = sessionRefusal(projectDir, target, plan, check) ?? claimRefusal(target, plan);
    if (refusal) return { ok: false, reason: refusal };
    const path = claimsDir(git);
    if (!path.ok) return path;
    const folder = lstatSync(path.value, { throwIfNoEntry: false });
    if (folder && (!folder.isDirectory() || readdirSync(path.value, { withFileTypes: true }).some((f) => f.name.endsWith(".json") && !f.isFile())))
      return { ok: false, reason: "cannot verify claim storage" };
    const claims = readClaimDocuments(path.value, deps.legacySource);
    if (!claims.ok) return claims;
    if (!isDeepStrictEqual(claims.value, plan.documents)) return { ok: false, reason: "claims changed during observation" };
    const trees = loadProtectedWorkspaces(git);
    if (!trees.ok) return trees;
    if (!isDeepStrictEqual(trees.value, plan.worktrees) || !trees.value.some((tree) => tree.path === directory(projectDir)))
      return { ok: false, reason: "workspace inventory changed or incomplete" };
    if (trees.value.some((tree) => tree.path !== target.path && inside(tree.path, target.path)))
      return { ok: false, reason: "nested checkout occupies this workspace" };
    return trees;
  } catch {
    return { ok: false, reason: "cannot verify workspace occupancy" };
  }
}

export async function observeTrees(deps: ManagedTreeDeps, verifyLease: VerifyLease): Promise<Result<ManagedTreeObservation>> {
  const held = verifyLease();
  if (!held.ok) return held;
  try {
    const writer = deps.verifyWriter(verifyLease);
    if (!writer.ok) return writer;
    const result = await deps.read();
    const current = verifyLease();
    return current.ok ? result : current;
  } catch {
    return { ok: false, reason: "cannot refresh workspace observations" };
  }
}
