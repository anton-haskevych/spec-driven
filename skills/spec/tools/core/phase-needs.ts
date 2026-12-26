import { prerequisiteRefs } from "./phase-edges";
import { implicitPredecessors, linearPredecessors } from "./work-kind";
import type { PhaseState, SpecState } from "./spec-state";

// Linear specs list only the previous phase: the direct dependency, which is what "unblocks" counts.
export function phaseNeeds(state: Pick<SpecState, "phases">, phase: PhaseState, index: number): string[] {
  if (phase.edges.declared) return phase.edges.needs;
  const earlier = implicitPredecessors(state.phases, index);
  return (state.phases.some(p => p.edges.declared) ? earlier : earlier.slice(-1)).map(p => p.id);
}

// A completed predecessor can hide an earlier open one.
export function needsOf(state: Pick<SpecState, "phases">, phase: PhaseState): string[] {
  const index = state.phases.indexOf(phase);
  if (state.phases.some((candidate) => candidate.edges.declared)) return phaseNeeds(state, phase, index);
  return linearPredecessors(state.phases, index, p => !p.done).map(p => p.id);
}

export function waitsOf(state: Pick<SpecState, "phases">, phase: PhaseState): string[] {
  return prerequisiteRefs(phase.edges, needsOf(state, phase));
}

export function waitsBySpec(states: ReadonlyMap<string, Pick<SpecState, "phases">>) {
  return new Map([...states].map(([spec, state]) => [spec, state.phases.map(p => ({
    id: p.id, work: p.work, done: p.done, openAfterDeploy: p.openAfterDeploy, waits: waitsOf(state, p),
  }))]));
}
