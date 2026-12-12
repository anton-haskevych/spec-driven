import { join } from "node:path";
import { isPrGroup } from "../claims/pr-claim";
import { exactPhase } from "../context/select-phase";
import { fullCommit } from "../core/commit";
import { samePhase } from "../core/phase-title";
import type { Result } from "../core/result";
import { DEFAULT_PR_GROUP, prBranch } from "../plan/docs/pr-doc";
import type { GroupLayout, SpecLayout } from "../pr/groups";
import { sameSource, sourceKey } from "../runtime/identity";
import type { SessionSnapshot, SourceRef } from "../runtime/sessions";
import type { Placement } from "../trees/place";
import type { Workspace } from "../workspaces/list";
import { ownerOf } from "../workspaces/owner";
import { checkoutPath, launchRequest } from "./request";

export interface InteractiveRequest {
  args: readonly string[];
  source: SourceRef;
  cwd: string;
  root: string;
  revision: string;
  commit: string;
}

interface Installation {
  source: SourceRef;
  root: string;
  version: string;
  revision: string;
  skill: string;
}

export interface LaunchEvidence {
  installation: Installation;
  published: SpecLayout;
  checkout: SpecLayout;
  placement: Placement;
  worktrees: readonly Workspace[];
  clean: boolean;
  snapshot: SessionSnapshot;
}

export interface InteractiveTarget {
  mode: "execute" | "resume";
  spec: string;
  phase: string;
  group: string;
  branch: string;
  cwd: string;
  commit: string;
  installation: Installation;
}

export function interactivePhase(args: readonly string[]): Result<Pick<InteractiveTarget, "mode" | "spec" | "phase">> {
  const [mode] = args;
  if ((mode !== "execute" && mode !== "resume") || args.length !== 3) {
    return { ok: false, reason: "interactive planning requires execute or resume with an explicit spec and phase" };
  }
  const parsed = launchRequest(args, "interactive");
  if (!parsed.ok) return parsed;
  const { spec, target: phase } = parsed.value;
  if (!phase) return { ok: false, reason: "missing launch phase" };
  return { ok: true, value: { mode, spec, phase } };
}

export function interactiveTarget(request: InteractiveRequest, evidence: LaunchEvidence): Result<InteractiveTarget> {
  const { args, commit, cwd } = request;
  const parsed = interactivePhase(args);
  if (!parsed.ok) return parsed;
  const { mode, spec, phase } = parsed.value;
  const { installation, published, checkout, placement } = evidence;
  if (!matchesInstallation(request, installation)) return { ok: false, reason: "launch source, skill or release mismatch" };
  const group = openGroup(published, spec, phase);
  if (!group || openGroup(checkout, spec, phase) !== group) {
    return { ok: false, reason: "expected one open code phase in the same published and checkout PR group" };
  }
  const lane = published.groups.get(group);
  const local = checkout.groups.get(group);
  if (!lane || !local || lane.branch !== prBranch(spec, group) || lane.branch !== placement.branch
    || published.mode !== checkout.mode || !sameLane(lane, local)) {
    return { ok: false, reason: "assigned branch or base differs from the published group" };
  }
  const refusal = checkoutRefusal(request, evidence);
  if (refusal) return { ok: false, reason: refusal };
  const pinned = { ...installation, source: { ...installation.source } };
  return { ok: true, value: { mode, spec, phase, group, branch: lane.branch, cwd, commit, installation: pinned } };
}

function sameLane(published: GroupLayout, local: GroupLayout): boolean {
  if (published.branch !== local.branch || published.shipsAlone !== local.shipsAlone) return false;
  if (published.base.kind === "default") return local.base.kind === "default";
  return local.base.kind === "spec-branch" && published.base.branch === local.base.branch;
}

export function matchesInstallation(request: InteractiveRequest, installed: Installation): boolean {
  return sameSource(request.source, installed.source) && !!request.source.key.trim() && request.source.key.trim() === request.source.key
    && checkoutPath(installed.root) && installed.root === request.root && installed.skill === join(installed.root, "skills/spec/SKILL.md")
    && !!installed.version.trim() && /^sha256:[a-f0-9]{64}$/.test(request.revision) && installed.revision === request.revision;
}

function openGroup(layout: SpecLayout, spec: string, id: string): string | undefined {
  if (layout.spec !== spec) return;
  const phases = [...layout.groups.values()].flatMap((group) => group.phases);
  const phase = exactPhase(phases, id);
  if (!phase || phase.done || !phase.code || layout.ungrouped.some((p) => samePhase(p.id, id))) return;
  const name = phase.edges.pr ?? DEFAULT_PR_GROUP;
  if (!isPrGroup(name) || !layout.groups.get(name)?.phases.includes(phase)) return;
  if ([...layout.groups.keys()].some((other) => other !== name && prBranch(spec, other) === prBranch(spec, name))) return;
  return name;
}

export function checkoutRefusal(request: InteractiveRequest, evidence: LaunchEvidence): string | undefined {
  const { placement, worktrees, snapshot } = evidence;
  if (placement.kind === "busy") return "assigned checkout is busy";
  if (placement.kind !== "found") return "verify setup and placement in the existing checkout first";
  const tree = worktrees.filter((w) => w.path === placement.path || w.branch === placement.branch);
  const current = tree[0];
  if (tree.length !== 1 || !current || !checkoutPath(current.path) || current.path !== placement.path || current.path !== request.cwd
    || current.branch !== placement.branch || current.detached || current.locked || current.prunable
    || !evidence.clean || !fullCommit(request.commit) || request.commit !== current.head) {
    return "require a clean assigned checkout on the selected branch and commit";
  }
  const { coverage, sessions } = snapshot;
  if (new Set(coverage.map((c) => sourceKey(c.source))).size !== coverage.length
    || !coverage.some((c) => sameSource(c.source, request.source) && c.state === "complete")
    || coverage.some((c) => c.state === "unavailable")) return "complete launch source coverage required";
  const paths = worktrees.map((w) => w.path);
  for (const session of sessions) {
    if (!checkoutPath(session.cwd) || !coverage.some((c) => sameSource(c.source, session.ref.source) && c.state === "complete")) {
      return "cannot verify session coverage or checkout";
    }
    if (ownerOf(session.cwd, paths) === current.path && (session.status === "busy" || session.attention)) return "assigned checkout is busy";
  }
}
