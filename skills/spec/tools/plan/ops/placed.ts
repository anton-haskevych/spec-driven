import { samePhase } from "../../core/phase-title";
import { phaseDocPath } from "../kinds";
import type { JoinedPlan } from "../state-source";

// The number and file a new phase got when its change was saved. They stay its own on the way: people name the phase by them.
export interface Placed {
  id: string;
  file: string;
}

// Undefined: both are still free.
export function placesTaken(plan: JoinedPlan, places: readonly Placed[]): { refused: string; taken?: string[] } | undefined {
  const has = (id: string) => plan.phases.find((phase) => samePhase(phase.id, id));
  const gone = places.flatMap(({ id }) => has(id) ?? []);
  if (gone.length) return { refused: gone.map(({ id, title }) => `phase ${id} of ${plan.spec.name} is "${title}" now`).join("; "), taken: gone.map(({ id }) => phaseDocPath(plan.spec.name, id)) };
  const owners = places.flatMap(({ file }) => plan.phases.filter((phase) => phase.file === file));
  return owners.length ? { refused: owners.map(({ file, id }) => `${file} already belongs to phase ${id}`).join("; ") } : undefined;
}
