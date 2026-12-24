import { prerequisites, type PhaseEdges, type WaitsUntil } from "../core/phase-edges";
import { parseRef, phasesInRef } from "../core/phase-ref";
import type { Relation } from "./relations";

// Work that a spec waits for, its own earlier phases included.
export interface NeededWork {
  spec: string;
  // An id or a range. Absent: the whole spec.
  phases?: string;
  until: WaitsUntil;
  // The phase that waits. Absent: the spec does.
  by?: string;
}

type Edges = Pick<PhaseEdges, "needs"> & { needsMerged?: readonly string[]; needsDeployed?: readonly string[] };

export interface WaitingPhase { id: string; done: boolean; edges: Edges }

// The one answer to "what does this spec wait for", for a crew's wait and for the news of a session.
export function neededWork(spec: string, relations: readonly Relation[], phases: readonly WaitingPhase[]): NeededWork[] {
  const own = phases.map(({ id }) => id);
  return [
    ...relations.flatMap(({ type, target, phases: range }): NeededWork[] => type === "needs" ? [{ spec: target, ...(range && { phases: range }), until: "completed" }] : []),
    ...phases.filter(({ done }) => !done).flatMap(({ id, edges }) => prerequisites(edges).map(({ ref, until }): NeededWork => {
      const { target, phases: range } = parseRef(ref.replace(/^phase\s+/i, ""));
      if (range) return { spec: target, phases: range, until, by: id };
      return phasesInRef(target, own).length ? { spec, phases: target, until, by: id } : { spec: target, until, by: id };
    })),
  ];
}
