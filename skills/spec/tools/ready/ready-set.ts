import { builds, needsReason } from "../core/work-kind";
import { prerequisites, type WaitsUntil } from "../core/phase-edges";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { resolvePhaseRef, satisfies } from "./refs";

export interface Waiting {
  phase: PhaseState;
  reasons: string[];
}

export interface ReadySet {
  ready: PhaseState[];
  waiting: Waiting[];
  edgesDeclared: boolean;
}

export function readySet(state: SpecState, nodes: ReadonlyMap<string, SpecNode>): ReadySet {
  const edgesDeclared = state.phases.some((phase) => phase.edges.declared);
  const ready: PhaseState[] = [];
  const waiting: Waiting[] = [];
  state.phases.forEach((phase, index) => {
    if (phase.done) return;
    const reasons = edgesDeclared ? declaredReasons(state, nodes, phase, index) : linearReasons(state, index);
    if (phase.pendingPush) reasons.push("Waiting for task publication");
    if (reasons.length > 0) waiting.push({ phase, reasons });
    else ready.push(phase);
  });
  return { ready: ready.toSorted((a, b) => Number(isWip(b)) - Number(isWip(a))), waiting, edgesDeclared };
}

export function isWip(phase: PhaseState): boolean {
  return !phase.done && (phase.summary?.deliverables.checked ?? 0) > 0;
}

function predecessors(state: SpecState, index: number): PhaseState[] {
  const phase = state.phases[index];
  const earlier = state.phases.slice(0, index);
  return phase && builds(phase) ? earlier.filter(p => !needsReason(p.work)) : earlier;
}

function linearReasons(state: SpecState, index: number): string[] {
  const earlier = predecessors(state, index).find((phase) => !phase.done);
  return earlier ? [`after phase ${earlier.id} (no edges declared, so order follows progress.md)`] : [];
}

// Linear specs list only the previous phase: the direct dependency, which is what "unblocks" counts.
export function phaseNeeds(state: SpecState, phase: PhaseState, index: number): string[] {
  if (phase.edges.declared) return phase.edges.needs;
  const earlier = predecessors(state, index);
  return (state.phases.some(p => p.edges.declared) ? earlier : earlier.slice(-1)).map(p => p.id);
}

function declaredReasons(state: SpecState, nodes: ReadonlyMap<string, SpecNode>, phase: PhaseState, index: number): string[] {
  return [
    ...prerequisites(phase.edges, phaseNeeds(state, phase, index)).flatMap(({ ref, until }) => unmet(ref, until, state, nodes)),
    ...sameFileBlockers(state, phase, index).map(id => `same files as ${id}; lands after it`),
  ];
}

const VERBS: Record<WaitsUntil, string> = { completed: "needs", merged: "needs merged", deployed: "needs deployed" };

function unmet(ref: string, until: WaitsUntil, state: SpecState, nodes: ReadonlyMap<string, SpecNode>): string[] {
  const resolution = resolvePhaseRef(ref, state, nodes);
  if (resolution.kind === "unknown") return [`${VERBS[until]} ${ref} (${resolution.reason})`];
  const open = resolution.phases.filter((phase) => !satisfies(phase, until)).map((phase) => phase.label);
  return open.length > 0 ? [`${VERBS[until]} ${open.join(", ")}`] : [];
}

export function shareFiles(phase: PhaseState, other: PhaseState): boolean {
  return phase.edges.sameFilesAs.includes(other.id) || other.edges.sameFilesAs.includes(phase.id);
}

export function sameFileBlockers(state: SpecState, phase: PhaseState, index: number): string[] {
  if (isWip(phase)) return [];
  return state.phases.flatMap((other, otherIndex) => {
    if (!shareFiles(phase, other) || other.done || other === phase) return [];
    return isWip(other) || otherIndex < index ? [other.id] : [];
  });
}

// readySet's rule, not phaseNeeds': a linear phase waits on the nearest earlier *open* phase.
export function needsOf(state: SpecState, phase: PhaseState): string[] {
  const index = state.phases.indexOf(phase);
  if (state.phases.some((candidate) => candidate.edges.declared)) return phaseNeeds(state, phase, index);
  const earlier = predecessors(state, index).findLast((candidate) => !candidate.done);
  return earlier ? [earlier.id] : [];
}
