import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../../board/load";
import type { Board } from "../../../board/model";
import { isOffered, ownerOf } from "../../../core/people";
import type { ShipMode } from "../../../core/spec-meta";
import type { SpecNode } from "../../../graph/nodes";
import { interactiveTarget, type LaunchEvidence } from "../../../launch/interactive";
import { planInteractivePr, type InteractivePrEvidence } from "../../../launch/interactive-pr";
import { checkoutPath } from "../../../launch/request";
import { selectInstallation, type RoutingEvidence } from "../../../launch/routing";
import type { MergeMethod } from "../../../playbook/settings";
import { HOLD_LABEL } from "../../../pr/actions/hold";
import type { SpecLayout } from "../../../pr/groups";
import type { ManagedTarget } from "../../../trees/managed-state";
import type { ManagedOffer } from "../../../crew/managed-tick-picks";
import type { ReservationRequest } from "../../../crew/reservations";
import type { WorkerRun } from "../../../crew/worker-authority";

export interface ManagedChoice {
  target: ReservationRequest["target"];
  assignment: ManagedTarget;
  owner: string | null;
  hold: boolean;
  host?: string;
  number?: number;
}

export interface ManagedPlacements {
  executionShipInBrief?: true;
  installations: RoutingEvidence["installations"];
  projectShip: ShipMode | null;
  checkouts: readonly {
    assignment: ManagedTarget;
    clean: boolean;
    checkout: SpecLayout;
    // Observed for mergeCommit. The recorded method can come from project defaults.
    pr?: InteractivePrEvidence["pr"] & {
      mergeMethod?: MergeMethod;
      reviewThreads?: { total: number; unresolved: number; outdatedUnresolved: number };
    };
    auto?: "merge" | "squash";
    // Applicable gate after matching the PR files to deploy.paths. Null explicitly means none.
    deployGate?: string | null;
    deployment?: { gate: string; mergeCommit: string; status: "pending" | "live" | "failed" | "unknown" };
  }[];
}

export function reviewBlocked(pr: NonNullable<ManagedPlacements["checkouts"][number]["pr"]>) {
  return pr.mergeStateStatus === "BLOCKED" || (pr.reviewThreads !== undefined && (pr.reviewThreads.unresolved !== 0 || pr.reviewThreads.outdatedUnresolved !== 0));
}

interface Snapshot extends ManagedPlacements {
  current: WorkerRun;
  inputs: RuntimeBoardInputs;
}

export function managedOffers(
  choices: readonly ManagedChoice[], sample: Snapshot, board: Board, node: SpecNode, published: SpecLayout,
): ManagedOffer[] {
  const { current, inputs, installations, checkouts, projectShip } = sample;
  const { session, machine, user } = current.owner;
  const targets = checkouts.map(tree => tree.assignment);
  const routing = { session, board, installations, targets };
  const owner = ownerOf(node.meta);
  const ship = node.meta.ship ?? projectShip;
  const { prs, snapshot, worktrees } = inputs;
  if (prs === "local" || !prs.ok || !inputs.remoteDocuments || !isOffered(owner, current.runner)) return [];
  const documents = [...inputs.documents, ...inputs.remoteDocuments.map(remote => remote.document)];

  const offers: ManagedOffer[] = [];
  for (const choice of choices) {
    const { target, assignment, host, number, hold, owner: expected } = choice;
    const { spec, kind, id } = target;
    const { path: cwd, branch, head, base } = assignment;
    if (spec !== node.spec.name || (current.spec !== null && spec !== current.spec)
      || expected !== (owner ?? null) || typeof hold !== "boolean"
      || !base.url || base.branch !== board.base.branch || base.head !== board.base.sha
      || branch === base.branch || cwd === board.here || worktrees.some(w => w.path === cwd && w.isMain)
      || documents.some(({ claim }) => claim.workspace === cwd || claim.branch === branch)) continue;
    const trees = checkouts.filter(t => t.assignment.path === cwd || t.assignment.branch === branch);
    const tree = trees[0];
    if (trees.length !== 1 || !tree || !isDeepStrictEqual(tree.assignment, assignment)) continue;
    const selected = selectInstallation(routing, host);
    if (!selected.ok) continue;
    const { source, revision, root } = selected.value;
    const launch: LaunchEvidence = {
      installation: selected.value, published, checkout: tree.checkout, snapshot, worktrees,
      placement: { kind: "found", branch, path: cwd }, clean: tree.clean,
    };
    const request = { machine, user, target, source, revision, cwd };
    const open = prs.value.filter(row => row.state === "OPEN" && row.branch === branch);
    if (kind === "execute") {
      const row = board.lanes.ready.find(r => r.spec === spec && r.phase === id && r.next === "execute");
      if (!row?.target || !("workspace" in row.target) || row.target.workspace !== cwd || row.owner !== owner
        || open.length || tree.pr || number !== undefined) continue;
      const phase = interactiveTarget({ args: [kind, spec, id], source, revision, root, cwd, commit: head }, launch);
      if (!phase.ok || phase.value.phase !== id) continue;
      const reviewHold = ship === "hold-for-review" || (!ship && !!published.finalPr);
      offers.push({ request, owner: expected, hold: hold || (!sample.executionShipInBrief && reviewHold) });
    } else if (kind === "babysit") {
      const offer = sitterOffer(choice, sample, request, { tree, routing, launch, node });
      if (offer) offers.push(offer);
    }
  }
  return offers;
}

function sitterOffer(choice: ManagedChoice, sample: Snapshot, request: ReservationRequest, { tree, routing, launch, node }: {
  tree: ManagedPlacements["checkouts"][number]; routing: RoutingEvidence; launch: LaunchEvidence; node: SpecNode;
}): ManagedOffer | undefined {
  const { target: { spec, id }, number, host, hold, owner: expected } = choice;
  const { branch, head, base, path: cwd } = tree.assignment;
  const { inputs, projectShip, current } = sample;
  const { prs } = inputs;
  if (number === undefined || !tree.pr || prs === "local" || !prs.ok) return;
  const open = prs.value.filter(row => row.state === "OPEN" && row.branch === branch);
  const owner = ownerOf(node.meta);
  const ship = node.meta.ship ?? projectShip;
  const listed = open[0];
  const doc = inputs.prDocs.get(spec)?.find(d => d.group === id);
  if (!doc || doc.branch !== branch || doc.number !== number || doc.headRefOid !== head
    || (doc.state !== "open" && doc.state !== "green")
    || open.length !== 1 || !listed || listed.number !== number || listed.headRefOid !== head
    || listed.draft || listed.labels?.some(label => label.toLowerCase() === HOLD_LABEL)
    || (listed.review ?? "none") !== tree.pr.review || (!hold && !ship)) return;
  const plan = planInteractivePr({ spec, group: id, number, head, cwd, owner, host, hold }, {
    ...routing, node, launch, pr: tree.pr, projectShip: projectShip ?? undefined,
  });
  if (!plan.ok) return;
  const held = plan.value.request.args[3] === "hold";
  if (!held && reviewBlocked(tree.pr)) return;
  const auto = !held && ship === "auto" && current.spec === spec && current.capacityScope && tree.auto;
  const heldPr = (held || auto) && checkoutPath(base.url)
    ? { number, head, origin: base.url, base: base.branch, baseHead: base.head, ...(auto && { auto }),
      ...(tree.deployGate !== undefined && { deployGate: tree.deployGate }) } : undefined;
  return { request: heldPr ? { ...request, heldPr } : request, owner: expected, hold: held };
}
