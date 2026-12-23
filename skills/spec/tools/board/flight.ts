import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { phaseNeeds, readySet } from "../ready/ready-set";
import type { PhaseActivity } from "./activity";
import { heldName } from "../claims/rules";
import { indexBoardClaims } from "./claim-index";
import type { BoardInputs, HeldClaim } from "./inputs";
import type { FlightRow } from "./model";
import { flightTargets } from "./flight-targets";
import { resolvedPhaseKeys } from "./phase-keys";
import { rowKey, splitKey } from "../core/row-key";

export { isOnBoard } from "./flight-targets";

export interface WorkspaceReady {
  workspace: string;
  needs: string[];
}

export function flightRows(activity: ReadonlyMap<string, PhaseActivity>, inputs: BoardInputs): FlightRow[] {
  return flightTargets(activity, claimsOnBoard(inputs), inputs, heldName);
}

// Done claims are finished work and gone ones lost their worktree: neither is in flight. When a phase has
// both, the local claim (listed last) wins over another machine's.
export function claimsOnBoard(inputs: BoardInputs): Map<string, HeldClaim> {
  return indexBoardClaims(inputs.claims);
}

// Phases that become ready when one workspace's ticks count as done. Base stays untouched: each
// workspace gets its own copy, and a phase ready in more than one stays blocked.
export function readyInWorkspaces(state: SpecState, activity: ReadonlyMap<string, PhaseActivity>, nodes: ReadonlyMap<string, SpecNode>): Map<string, WorkspaceReady> {
  const candidates = new Map<string, WorkspaceReady[]>();
  for (const [workspace, ticked] of tickedByWorkspace(state.spec.name, activity)) {
    const overlay = { ...state, phases: state.phases.map((phase) => (ticked.has(phase.id) ? { ...phase, done: true } : phase)) };
    for (const phase of readySet(overlay, nodes).ready) {
      const index = state.phases.findIndex((candidate) => candidate.id === phase.id);
      const needed = resolvedPhaseKeys(phaseNeeds(state, phase, index), state, nodes).map((target) => target.key);
      const needs = [...ticked].filter((id) => needed.includes(rowKey({ spec: state.spec.name, phase: id })));
      candidates.set(phase.id, [...(candidates.get(phase.id) ?? []), { workspace, needs }]);
    }
  }
  return new Map([...candidates].flatMap(([phase, found]) => (found.length === 1 && found[0] ? [[phase, found[0]] as const] : [])));
}

function tickedByWorkspace(spec: string, activity: ReadonlyMap<string, PhaseActivity>): Map<string, Set<string>> {
  const byWorkspace = new Map<string, Set<string>>();
  for (const [key, { tickedIn }] of activity) {
    const { spec: owner, phase } = splitKey(key);
    if (owner !== spec || phase === undefined) continue;
    for (const workspace of tickedIn) byWorkspace.set(workspace, (byWorkspace.get(workspace) ?? new Set()).add(phase));
  }
  return byWorkspace;
}
