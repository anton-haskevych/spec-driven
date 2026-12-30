import { samePhase } from "../../core/phase-title";
import { phaseDocPath } from "../kinds";
import type { RecordPlan } from "../../record/write";
import type { JoinedPlan } from "../state-source";

// The number and file a new phase got when its change was saved. They stay its own on the way: people name the phase by them.
export interface Placed {
  id: string;
  file: string;
}

// Undefined: both are still free.
export function placesTaken(plan: JoinedPlan, places: readonly Placed[]): { refused: string } | undefined {
  const has = (id: string) => plan.phases.find((phase) => samePhase(phase.id, id));
  const gone = places.flatMap(({ id }) => has(id) ?? []);
  if (gone.length) return { refused: gone.map(({ id, title }) => `phase ${id} of ${plan.spec.name} is "${title}" now`).join("; ") };
  const owners = places.flatMap(({ file }) => plan.phases.filter((phase) => phase.file === file));
  return owners.length ? { refused: owners.map(({ file, id }) => `${file} already belongs to phase ${id}`).join("; ") } : undefined;
}

// A change that brings new phases. However it is refused, a phase of that number is somebody else's then, and what was saved
// for its own ones must not reach it.
export function bringing(places: readonly { spec: string; id: string }[], plan: RecordPlan): RecordPlan {
  return (view) => {
    const planned = plan(view);
    return "refused" in planned ? { ...planned, taken: places.map(({ spec, id }) => phaseDocPath(spec, id)) } : planned;
  };
}
