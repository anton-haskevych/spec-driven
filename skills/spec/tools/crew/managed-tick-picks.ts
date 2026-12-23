import { prerequisiteRefs } from "../core/phase-edges";
import { parseRef, phasesInRef } from "../graph/relations";
import type { QuestionRow } from "../questions/list";
import { aboutOf } from "../questions/question-doc";
import { type PickInputs } from "./pick";
import type { ReservationRequest } from "./reservations";
import { targetKey } from "./reservations-document";
import type { RunFile } from "./run-state";

type Target = ReservationRequest["target"];

export interface ManagedOffer {
  request: ReservationRequest;
  owner: string | null;
  hold: boolean;
}

export interface ManagedTickWorld extends Pick<PickInputs, "states" | "layouts" | "ready"> {
  run: RunFile;
  otherRuns: readonly RunFile[];
  authorizedOffers: readonly ManagedOffer[];
  questions: readonly QuestionRow[];
  held: readonly Target[];
  reviews?: readonly {
    spec: string; group: string; number: number; head: string;
    reason: "hold-for-review" | "review-required" | "changes-requested";
  }[];
  noLaunch?: boolean;
}

export function parkedPhases(world: Pick<ManagedTickWorld, "run" | "questions" | "states">) {
  const parked = new Set<string>();
  const key = (spec: string, id: string) => targetKey({ kind: "execute", spec, id });
  for (const { spec, phase } of world.run.unanswered) parked.add(key(spec, phase));
  for (const question of world.questions) {
    const about = aboutOf(question.about);
    if (!question.answer && about?.spec === question.spec) parked.add(key(about.spec, about.phase));
  }
  if (!parked.size) return parked;
  const blocked = (spec: string, raw: string) => {
    const ref = raw.replace(/^phase\s+/i, "").trim();
    const { target, phases } = ref.includes("#") || world.states.has(ref) ? parseRef(ref) : { target: spec, phases: ref };
    const ids = world.states.get(target)?.phases.map(p => p.id) ?? [];
    return (phases ? phasesInRef(phases, ids) : ids).some(id => parked.has(key(target, id)));
  };
  let previous: number;
  do {
    previous = parked.size;
    for (const [spec, state] of world.states) {
      for (const { id, edges } of state.phases) {
        if (prerequisiteRefs(edges).some(ref => blocked(spec, ref))) parked.add(key(spec, id));
      }
    }
  } while (previous !== parked.size);
  return parked;
}

