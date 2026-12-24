import { phaseFinished } from "../core/spec-state";
import { compareSchedule } from "../core/schedule";
import { prerequisiteRefs } from "../core/phase-edges";
import type { SpecState } from "../core/spec-state";
import { isFinished, type SpecNode } from "../graph/nodes";
import { inFlightOverlaps } from "../graph/overlap";
import { isLaneGroup } from "../plan/docs/spec-branch-rules";
import { phaseNeeds, shareFiles } from "../ready/ready-set";
import type { FlightRow, ReadyRow } from "./model";
import type { BoardInputs } from "./inputs";
import { resolvedPhaseKeys } from "./phase-keys";
import { rowKey } from "../core/row-key";

// Focus rows first, by lane position (ledger: decision-focus-is-not-priority); then urgency.
export function rankReady(rows: readonly ReadyRow[]): ReadyRow[] {
  return rows.toSorted(
    (a, b) =>
      (a.focus ?? Infinity) - (b.focus ?? Infinity) ||
      Number(b.overdue) - Number(a.overdue) ||
      compareSchedule(a, b) ||
      b.unblocks - a.unblocks ||
      (b.updated ?? "").localeCompare(a.updated ?? "") ||
      a.spec.localeCompare(b.spec),
  );
}

export function unblockCounts(states: ReadonlyMap<string, SpecState>, nodes: ReadonlyMap<string, SpecNode>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const state of states.values()) {
    const node = nodes.get(state.spec.name);
    if (node && isFinished(node)) continue;
    state.phases.forEach((phase, index) => {
      if (phase.done) return;
      const refs = prerequisiteRefs(phase.edges, phaseNeeds(state, phase, index));
      const keys = new Set(resolvedPhaseKeys(refs, state, nodes).map((target) => target.key));
      for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    });
  }
  return counts;
}

// ★ = this row can start now without touching files that work in flight is changing.
export function markSafe(rows: readonly ReadyRow[], inFlight: readonly FlightRow[], nodes: ReadonlyMap<string, SpecNode>,
  states: ReadonlyMap<string, SpecState>, verifyLanes?: BoardInputs["joinedActivity"]): ReadyRow[] {
  const flyingSpecs = new Set(inFlight.map((row) => row.spec));
  const flights = new Map(inFlight.map(row => [rowKey(row), row]));
  return rows.map((row) => {
    if (!row.safe) return row;
    const overlaps = inFlightOverlaps(nodes, row.spec, flyingSpecs);
    const sibling = hasSameFilesSiblingInFlight(row, states.get(row.spec), flights, nodes.get(row.spec), verifyLanes);
    if (!overlaps.length && !sibling) return row;
    return { ...row, safe: false, ...(overlaps.length && { sharesWith: overlaps.map(o => o.other) }),
      ...(verifyLanes && !sibling && { coordination: overlaps }) };
  });
}

function hasSameFilesSiblingInFlight(row: ReadyRow, state: SpecState | undefined, flights: ReadonlyMap<string, FlightRow>,
  node: SpecNode | undefined, verifyLanes?: BoardInputs["joinedActivity"]): boolean {
  const phase = state?.phases.find((candidate) => candidate.id === row.phase);
  if (!state || !phase) return false;
  return state.phases.some(other => {
    if (!shareFiles(phase, other)) return false;
    const key = rowKey({ spec: row.spec, phase: other.id });
    const flight = flights.get(key);
    if (!flight) return false;
    const settled = !flight.session || flight.session.status === "idle" || flight.session.status === "closed";
    const group = other.edges.pr;
    if (!row.prGroup || !isLaneGroup(node?.specBranch, row.prGroup) || !group || group !== flight.prGroup ||
      !phaseFinished(other) || flight.alsoIn?.length || flight.next !== "ticked on branch, not merged" ||
      flight.holder !== undefined || !settled) return true;
    if (group === row.prGroup) return !row.target || !("workspace" in row.target) || row.target.workspace !== flight.workspace;
    // Only crew selection can prove remote integration before dispatch.
    return !isLaneGroup(node?.specBranch, group) || verifyLanes?.get(key)?.built?.prGroup !== group;
  });
}
