import type { PhaseState, SpecState } from "../core/spec-state";
import { worksApart } from "../core/work-kind";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { prTreeName } from "../plan/docs/pr-doc";
import type { TreeName } from "../trees/naming";
import { groupBase, specLayout, type GroupBase, type SpecLayout } from "./groups";

export interface PhasePlace {
  name: TreeName;
  base: GroupBase;
  // Every phase that works there.
  phases: string[];
  // A setup or check phase's own: found by its branch alone, never by where somebody began it.
  isOwn: boolean;
  prGroup?: string;
}

// The one answer to "where does this phase work". A setup or check phase that `layout` lacks isn't on the default branch
// yet. Such a plan is in files, so it has no shared branch.
export function placeOf(state: SpecState, layout: SpecLayout | undefined, phase: PhaseState): PhasePlace {
  const own = layout?.ownPlaces.get(phase.id) ?? specLayout(state).ownPlaces.get(phase.id);
  if (own) return { name: { branch: own.branch, folder: own.folder }, base: own.base, phases: [phase.id], isOwn: true };
  const prGroup = phase.edges.pr;
  return {
    name: prTreeName(state.spec.name, prGroup ?? DEFAULT_PR_GROUP), base: groupBase(layout, prGroup), phases: phasesInGroup(state, prGroup), isOwn: false,
    ...(prGroup !== undefined && { prGroup }),
  };
}

export function phasesInGroup(state: SpecState, prGroup: string | undefined): string[] {
  return state.phases.filter((phase) => phase.edges.pr === prGroup && !worksApart(phase)).map(({ id }) => id);
}
