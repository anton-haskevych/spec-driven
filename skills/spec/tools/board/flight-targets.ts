import { onDemand } from "../core/on-demand";
import { prClaimGroup } from "../claims/pr-claim";
import type { ClaimStatus } from "../claims/rules";
import type { SpecState } from "../core/spec-state";
import { hasFinishedStatus, isFinished, type SpecNode } from "../graph/nodes";
import type { PhaseActivity } from "./activity";
import type { BoardInputs } from "./inputs";
import { shownPrGroup } from "./joined-activity";
import type { FlightRow } from "./model";
import { ownerField } from "./people";
import { rowKey, splitKey } from "../core/row-key";

export type FlightScope = Pick<BoardInputs, "nodes" | "workspaces">;

interface FlightClaim {
  status: ClaimStatus;
  claim: { workspace: string };
}

export type FlightTargetRow = Omit<FlightRow, "session" | "pr">;

// Takes 60 ms to make.
const keyOrder = onDemand(() => new Intl.Collator("en", { numeric: true }));
const NO_ACTIVITY: PhaseActivity = { tickedIn: [], wipIn: [] };

export function flightTargets<Claim extends FlightClaim>(
  activity: ReadonlyMap<string, PhaseActivity>, claims: ReadonlyMap<string, Claim>,
  scope: FlightScope, holderName: (claim: Claim) => string,
): FlightTargetRow[] {
  return [...new Set([...activity.keys(), ...claims.keys()])]
    .map((key) => ({ ...splitKey(key), ...(activity.get(key) ?? NO_ACTIVITY), held: claims.get(key) }))
    .filter(({ spec, built }) => isOnBoard(specNode(spec, scope)) || (built !== undefined && stillOpen(specNode(spec, scope))))
    .toSorted((a, b) => keyOrder().compare(rowKey(a), rowKey(b)))
    .map(({ spec, phase, tickedIn, wipIn, built, held }): FlightTargetRow => {
      const [workspace = held?.status === "remote" ? "" : (held?.claim.workspace ?? ""), ...alsoIn] = tickedIn.length > 0 ? tickedIn : wipIn;
      const node = specNode(spec, scope);
      const prGroup = (built ? shownPrGroup(built.prGroup) : undefined)
        ?? workspaceState(spec, workspace, scope)?.phases.find((candidate) => candidate.id === phase)?.edges.pr
        ?? (phase === undefined ? undefined : prClaimGroup(phase));
      return {
        spec,
        phase,
        ...(prGroup ? { prGroup } : {}),
        workspace,
        ...(alsoIn.length > 0 && tickedIn.length > 0 ? { alsoIn } : {}),
        ...(held ? { holder: holderName(held) } : {}),
        ...(node ? ownerField(node.meta) : {}),
        ...(workspace ? { target: { workspace } } : {}),
        next: built?.prNotOpened ? "built, PR not opened" : tickedIn.length > 0 || built ? "ticked on branch, not merged" : "executing",
      };
    });
}

export function specNode(spec: string, inputs: FlightScope): SpecNode | undefined {
  return inputs.nodes.get(spec) ?? inputs.workspaces.find((workspace) => workspace.branchOnly.has(spec))?.branchOnly.get(spec);
}

export function isOnBoard(node: SpecNode | undefined): node is SpecNode {
  return node !== undefined && !isFinished(node) && node.status !== "paused";
}

// Every phase built reads as finished, yet the PR is still to open or merge: only an ending status closes it.
function stillOpen(node: SpecNode | undefined): boolean {
  return node !== undefined && !hasFinishedStatus(node) && node.status !== "paused";
}

function workspaceState(spec: string, path: string, inputs: FlightScope): SpecState | undefined {
  return inputs.workspaces.find((workspace) => workspace.path === path)?.states.get(spec);
}
