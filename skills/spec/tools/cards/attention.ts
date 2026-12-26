import type { PhaseStage } from "../plan/phase-stage";
import { holdsSpecOpen } from "../core/spec-completion";
import type { WorkKind } from "../core/work-kind";
import { parseRef, phasesInRef } from "../core/phase-ref";
import type { CardDoc } from "./card-doc";

export interface CoveredPhase {
  work?: WorkKind;
  required?: boolean;
  retired?: true;
  id: string;
  stage: PhaseStage;
  finished: boolean;
}

export type CardAttention =
  | { kind: "card-close"; card: string; title: string; covers: string[] }
  | { kind: "card-open"; card: string; title: string; open: string[] };

// The board proposes a close; Claude closes it with evidence, since merged isn't always live or told.
// A card marked done while a phase it names is open is flagged (wave 1: c38 read as open after its demo).
export function cardAttention(cards: readonly CardDoc[], phasesOf: (spec: string) => readonly CoveredPhase[] | undefined): CardAttention[] {
  return cards.flatMap((card): CardAttention[] => {
    if (!card.coveredBy.length) return [];
    if (card.status === "open" || card.status === "doing") {
      const complete = card.coveredBy.every(ref => {
        const named = parseRef(ref).phases;
        const promised = coveredPhases(ref, phasesOf).filter(({ phase }) => named || holdsSpecOpen(phase));
        return promised.length > 0 && promised.every(({ phase }) => phase.finished && !phase.retired);
      });
      return complete ? [{ kind: "card-close", card: card.id, title: card.title, covers: card.coveredBy }] : [];
    }
    if (card.status !== "done") return [];
    // A whole-spec cover says where the work lives, not that all of it was promised (Academy's done cards).
    const named = [...new Set(card.coveredBy.filter((ref) => parseRef(ref).phases).flatMap((ref) => coveredPhases(ref, phasesOf)).filter(({ phase }) => !phase.finished).map(({ spec, phase }) => `${spec}#${phase.id} is ${phase.stage === "todo" ? "open" : phase.stage}`))];
    return named.length > 0 ? [{ kind: "card-open", card: card.id, title: card.title, open: named }] : [];
  });
}

export function coveredPhases(ref: string, phasesOf: (spec: string) => readonly CoveredPhase[] | undefined): { spec: string; phase: CoveredPhase }[] {
  const { target, phases } = parseRef(ref);
  const all = phasesOf(target) ?? [];
  const ids = phases ? new Set(phasesInRef(phases, all.map((phase) => phase.id))) : undefined;
  return all.filter((phase) => !ids || ids.has(phase.id)).map((phase) => ({ spec: target, phase }));
}
