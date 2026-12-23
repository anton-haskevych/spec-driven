import type { ReadyRow } from "../../board/model";
import { prerequisiteRefs } from "../../core/phase-edges";
import type { SpecState } from "../../core/spec-state";
import { phasesInRef } from "../../graph/relations";
import { phaseNeeds, isWip } from "../../ready/ready-set";

export function preferredGroups(value: unknown, phases: readonly string[], problems: string[]): string[][] | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value) || !value.every(group => Array.isArray(group) && group.length && group.every(id => phases.includes(id)))) {
    problems.push("Expected preferredOrder groups with known phase ids");
    return;
  }
  const ids = value.flat();
  if (new Set(ids).size !== ids.length) problems.push("Duplicate preferred phase");
  return value;
}

function priorities(state: SpecState) {
  const ranks = new Map<string, number>();
  const ids = state.phases.map(p => p.id);
  function visit(id: string, rank: number) {
    const index = ids.indexOf(id);
    const phase = state.phases[index];
    if (!phase || phase.done || ranks.has(id)) return;
    ranks.set(id, rank);
    const refs = prerequisiteRefs(phase.edges, phaseNeeds(state, phase, index));
    for (const ref of refs) {
      const local = ref.startsWith(state.spec.name + "#") ? ref.slice(state.spec.name.length + 1) : ref;
      for (const required of phasesInRef(local, ids)) visit(required, rank);
    }
    if (isWip(phase)) return;
    state.phases.forEach((other, i) => {
      if ((i < index || isWip(other)) && (phase.edges.sameFilesAs.includes(other.id) || other.edges.sameFilesAs.includes(id))) visit(other.id, rank);
    });
  }
  state.preferredOrder?.forEach((group, rank) => group.forEach(id => visit(id, rank)));
  return ranks;
}

export function applyPreferences(rows: ReadyRow[], states: ReadonlyMap<string, SpecState>) {
  const ordered = [...rows];
  for (const [name, state] of states) {
    if (!state.preferredOrder?.length) continue;
    const ranks = priorities(state);
    const positions = rows.flatMap((r, index) => r.spec === name && r.phase ? [index] : []);
    const rank = (i: number) => ranks.get(rows[i]!.phase!) ?? Infinity;
    const sorted = positions.toSorted((a,b) => rank(a) - rank(b));
    positions.forEach((index, i) => { ordered[index] = rows[sorted[i]!]!; });
  }
  return ordered;
}
