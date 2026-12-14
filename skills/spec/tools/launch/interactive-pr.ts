import { isDeepStrictEqual } from "node:util";
import { toPrCell } from "../board/flight-pr";
import { BOARD_VERSION, type Board, type FlightRow, type PrCell } from "../board/model";
import { rowKey } from "../board/phase-keys";
import { fullCommit } from "../core/commit";
import { isOffered, ownerOf } from "../core/people";
import type { Result } from "../core/result";
import type { ShipMode } from "../core/spec-meta";
import { hasFinishedStatus, type SpecNode } from "../graph/nodes";
import { DEFAULT_PR_GROUP, prBranch } from "../plan/docs/pr-doc";
import { HOLD_LABEL } from "../pr/actions/hold";
import { laneHeadRefusal } from "../pr/actions/lane-head";
import { summarizeChecks } from "../pr/checks/checks";
import type { PrReview } from "../pr/checks/rollup";
import type { PrView } from "../pr/checks/types";
import type { SpecLayout } from "../pr/groups";
import { sameSource } from "../runtime/identity";
import type { ManagedTarget } from "../trees/managed-state";
import { ownerOf as workspaceOf } from "../workspaces/owner";
import { checkoutRefusal, matchesInstallation, type InteractiveRequest, type LaunchEvidence } from "./interactive";
import { launchRequest } from "./request";
import { selectInstallation, type RoutingEvidence } from "./routing";

export interface PrContinuation {
  spec: string;
  group: string;
  number: number;
  head: string;
  cwd: string;
  owner: string | undefined;
  host?: string;
  hold?: boolean;
}

export interface ObservedPr extends PrView {
  checksHead?: string;
  external?: readonly string[];
  origin: string;
  crossRepository: boolean;
  baseRefOid: string;
  labels: readonly string[];
  review: PrReview | "none" | "unknown";
  reviewedHead?: string;
  reviewThreads?: { total: number; unresolved: number; outdatedUnresolved: number };
  deployment: "clear" | "held" | "unknown";
}

export interface InteractivePrEvidence extends RoutingEvidence {
  node: SpecNode;
  projectShip?: ShipMode;
  launch: LaunchEvidence;
  pr: ObservedPr;
}

export interface PrPlan {
  prNumber: number;
  request: InteractiveRequest;
  assignment: ManagedTarget;
}

// The caller must verify managed reuse (including claims) under the lease before any launch.
export function planInteractivePr(choice: PrContinuation, evidence: InteractivePrEvidence): Result<PrPlan> {
  const { spec, group, number, head, cwd } = choice;
  const { board, node, launch, pr } = evidence;
  const hold = choice.hold || (pr.review !== "approved" && (node.meta.ship ?? evidence.projectShip) === "hold-for-review");
  const args = ["babysit", spec, group, ...(hold ? ["hold"] : [])];
  const parsed = launchRequest(args, "interactive");
  if (!parsed.ok) return parsed;
  if (group.toLowerCase() === "hold") return { ok: false, reason: "hold is reserved for the babysit flag" };
  const selected = selectInstallation(evidence, choice.host);
  if (!selected.ok) return selected;
  const { source, root, revision } = selected.value;
  const request = { args, source: { ...source }, root, revision, cwd, commit: head };
  if (!matchesInstallation(request, launch.installation) || selected.value.version !== launch.installation.version
    || selected.value.skill !== launch.installation.skill) return { ok: false, reason: "babysitter installation changed" };
  if (!currentOwner(choice, board, node)) {
    return { ok: false, reason: "need a current board and matching spec owner" };
  }
  const branch = prBranch(spec, group);
  const tree = existingCheckout(request, branch, evidence);
  if (!tree.ok) return tree;
  if (!Number.isSafeInteger(number) || number < 1 || pr.number !== number || pr.state !== "OPEN" || pr.isDraft !== false
    || pr.crossRepository !== false || pr.headRefName !== branch || pr.headRefOid !== head || head === board.base.sha
    || pr.baseRefName !== board.base.branch || pr.baseRefOid !== board.base.sha) {
    return { ok: false, reason: "need the same open, non-draft PR on the exact branch, head and base" };
  }
  if ((pr.external !== undefined || pr.checksHead !== undefined) && pr.checksHead !== head)
    return { ok: false, reason: "need current checks on the exact PR head" };
  if (pr.deployment !== "clear" || (pr.review !== "none" && pr.review !== "approved")
    || (pr.review === "approved" && pr.reviewedHead !== head)
    || !pr.labels || pr.labels.some((label) => label.toLowerCase() === HOLD_LABEL)) {
    return { ok: false, reason: "review or deployment hold is unresolved" };
  }
  const ids = completedGroup(choice, launch, branch);
  if (!ids || !currentFlights(choice, board, branch, ids, pr)) {
    return { ok: false, reason: "need one completed, unclaimed PR group in its existing checkout without holds" };
  }
  return { ok: true, value: { prNumber: number, request, assignment: tree.value } };
}

function currentOwner({ spec, owner }: PrContinuation, { footer, base, me, version }: Board, node: SpecNode): boolean {
  return version === BOARD_VERSION && base.mode === "fetched" && fullCommit(base.sha)
    && !footer.duplicates.includes(spec) && footer.prs === undefined && footer.sessions === undefined && !footer.observation?.length
    && node.spec.name === spec && node.status !== "paused" && !hasFinishedStatus(node) && node.meta.stale === undefined
    && ownerOf(node.meta) === owner && isOffered(owner, me ?? "");
}

function existingCheckout(request: InteractiveRequest, branch: string, evidence: InteractivePrEvidence): Result<ManagedTarget> {
  const { board, launch, targets, session, pr } = evidence;
  const { cwd, commit } = request;
  const choices = targets.filter((t) => t.path === cwd || t.branch === branch);
  const tree = choices[0];
  if (choices.length !== 1 || !tree || tree.path !== cwd || tree.branch !== branch || tree.head !== commit
    || tree.base.head !== board.base.sha || tree.base.branch !== board.base.branch || !tree.base.url || tree.base.url !== pr.origin
    || launch.placement.branch !== branch || branch === board.base.branch || cwd === board.here || cwd === board.mainCheckout
    || launch.worktrees.some((w) => w.path === cwd && w.isMain)) return { ok: false, reason: "PR checkout or base changed" };
  const refusal = checkoutRefusal(request, launch);
  if (refusal) return { ok: false, reason: refusal };
  const { coverage, sessions } = launch.snapshot;
  const paths = launch.worktrees.map((w) => w.path);
  if (!coverage.some((c) => sameSource(c.source, session.source) && c.state === "complete")
    || sessions.some((s) => workspaceOf(s.cwd, paths) === cwd)) return { ok: false, reason: "cannot verify a free PR tree" };
  return { ok: true, value: structuredClone(tree) };
}

export function completedGroup({ spec, group }: Pick<PrContinuation, "spec" | "group">,
  { published, checkout }: Pick<LaunchEvidence, "published" | "checkout">, branch: string) {
  function lookup(layout: SpecLayout) {
    const lane = layout.groups.get(group);
    if (!lane || layout.spec !== spec || lane.branch !== branch || lane.base.kind !== "default" || laneHeadRefusal(layout, branch)
      || layout.finalPr?.head === branch || [...layout.groups.keys()].some((key) => key !== group && prBranch(spec, key) === branch)) return;
    const all = [...layout.groups.values()].flatMap((item) => item.phases).concat(layout.ungrouped);
    if (new Set(all.map((p) => p.id.toLowerCase())).size !== all.length) return;
    return lane;
  }
  const current = lookup(published);
  const local = lookup(checkout);
  if (!current || !local || published.mode !== checkout.mode || current.shipsAlone !== local.shipsAlone
    || !local.phases.length || current.phases.length !== local.phases.length) return;
  for (const [index, phase] of local.phases.entries()) {
    const known = current.phases[index];
    // File-backed ticks can still be on the PR branch only.
    if (!known?.code || !phase.code || !phase.done || known.id !== phase.id || known.pointer !== phase.pointer
      || known.edges.pr !== group || phase.edges.pr !== group) return;
  }
  return new Set(local.phases.map((phase) => phase.id));
}

function matchingChecks(pr: ObservedPr) {
  if (!pr.external) return () => true;
  const detail = toPrCell({ number: pr.number, state: "OPEN", branch: pr.headRefName, url: pr.url,
    draft: pr.isDraft, checks: summarizeChecks(pr.checks, pr.external) });
  return (cell: PrCell) => (cell.verdict === detail.verdict && cell.passing === detail.passing
    && cell.failing === detail.failing && cell.pending === detail.pending);
}

function currentFlights(choice: PrContinuation, { lanes }: Board, branch: string, ids: Set<string>, pr: ObservedPr): boolean {
  const { spec, group, number, cwd, owner } = choice;
  const samePhase = (row: { spec: string; phase?: string }) => row.spec === spec && !!row.phase && ids.has(row.phase);
  const inTree = (row: FlightRow) => row.workspace === cwd || row.alsoIn?.includes(cwd)
    || prBranch(row.spec, row.prGroup ?? DEFAULT_PR_GROUP) === branch || (row.pr && row.pr !== "unknown" && row.pr.number === number);
  const rows = lanes.inFlight.filter((row) => samePhase(row) || inTree(row));
  if (rows.length !== ids.size || new Set(rows.map((row) => row.phase)).size !== rows.length
    || lanes.ready.some((row) => samePhase(row) || row.next === "execute" && prBranch(row.spec, row.prGroup ?? DEFAULT_PR_GROUP) === branch)
    || lanes.blocked.some(samePhase)) return false;
  const keys = new Set([...ids].map((phase) => rowKey({ spec, phase })));
  if (lanes.needsYou.some((item) => item.kind === "deploy" && (samePhase(item) || item.waiting.some((key) => keys.has(key)))
    || item.kind === "question" && samePhase(item)
    || (item.kind === "pr-review" || item.kind === "pr-changes") && item.pr === number)) return false;
  const checksAgree = matchingChecks(pr);
  return rows.every((row) => samePhase(row) && (row.prGroup ?? DEFAULT_PR_GROUP) === group && row.owner === owner
    && row.workspace === cwd && row.target && "workspace" in row.target && row.target.workspace === cwd && !row.alsoIn?.length
    && row.holder === undefined && row.session === undefined && row.pr && row.pr !== "unknown" && row.pr.listed
    && row.pr.number === number && !row.pr.state && !row.pr.draft && !row.pr.held && !row.pr.babysitting
    && checksAgree(row.pr) && row.pr.review === (pr.review === "approved" ? "approved" : undefined)
    && ["ticked on branch, not merged", "merge", "fix CI"].includes(row.next));
}
