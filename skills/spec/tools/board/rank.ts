import { compareSchedule } from "../core/schedule";
import type { SpecState } from "../core/spec-state";
import { isFinished, type SpecNode } from "../graph/nodes";
import { inFlightOverlaps } from "../graph/overlap";
import { isLaneGroup } from "../plan/docs/spec-branch-rules";
import { phaseNeeds, shareFiles } from "../ready/ready-set";
import type { FlightRow, ReadyRow } from "./model";
import { resolvedPhaseKeys, rowKey } from "./phase-keys";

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
      const refs = [...phaseNeeds(state, phase, index), ...phase.edges.needsDeployed];
      const keys = new Set(resolvedPhaseKeys(refs, state, nodes).map((target) => target.key));
      for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    });
  }
  return counts;
}

// ★ = this row can start now without touching files that work in flight is changing.
export function markSafe(rows: readonly ReadyRow[], inFlight: readonly FlightRow[], nodes: ReadonlyMap<string, SpecNode>, states: ReadonlyMap<string, SpecState>): ReadyRow[] {
  const flyingSpecs = new Set(inFlight.map((row) => row.spec));
  const flights = new Map(inFlight.map(row => [rowKey(row), row]));
  return rows.map((row) => {
    if (!row.safe) return row;
    const sharesWith = inFlightOverlaps(nodes, row.spec, flyingSpecs).map((overlap) => overlap.other);
    const lane = !!row.prGroup && isLaneGroup(nodes.get(row.spec)?.specBranch, row.prGroup);
    if (sharesWith.length === 0 && !hasSameFilesSiblingInFlight(row, states.get(row.spec), flights, lane)) return row;
    return { ...row, safe: false, ...(sharesWith.length > 0 ? { sharesWith } : {}) };
  });
}

function hasSameFilesSiblingInFlight(row: ReadyRow, state: SpecState | undefined, flights: ReadonlyMap<string, FlightRow>, lane: boolean): boolean {
  const phase = state?.phases.find((candidate) => candidate.id === row.phase);
  if (!state || !phase) return false;
  return state.phases.some(other => {
    if (!shareFiles(phase, other)) return false;
    const flight = flights.get(rowKey({ spec: row.spec, phase: other.id }));
    if (!flight) return false;
    // A finished lane stays visible until the final PR, which needs this next phase.
    const sameTree = row.target && "workspace" in row.target && row.target.workspace === flight.workspace;
    const settled = !flight.session || flight.session.status === "idle" || flight.session.status === "closed";
    return !(lane && other.done && !other.pendingPush && other.edges.pr === row.prGroup && flight.prGroup === row.prGroup
      && sameTree && !flight.alsoIn?.length && flight.next === "ticked on branch, not merged"
      && flight.holder === undefined && settled);
  });
}
