import { phaseStage, phaseWork } from "../plan/phase-stage";
import { completePlan } from "../plan/state-source";
import { cardAttention, type CardAttention, type CoveredPhase } from "../cards/attention";
import { readCards } from "../cards/read";
import { joinedCoverage } from "../cards/coverage";
import { recordViewOf } from "../record/read";
import type { BoardInputs } from "./inputs";

export function cardRows(inputs: Pick<BoardInputs, "plans" | "prDocs" | "nodes">): CardAttention[] {
  const view = recordViewOf(inputs.plans.record);
  return view ? cardAttention(readCards(view), (spec) => coveredPhasesOf(inputs, spec)) : [];
}

// A joined phase by its stage; a phase in files by its mark on the default branch, where a tick lands at merge.
export function coveredPhasesOf(inputs: Pick<BoardInputs, "plans" | "prDocs" | "nodes">, spec: string): CoveredPhase[] | undefined {
  const joined = inputs.plans.joined(spec);
  const marks = inputs.nodes.get(spec)?.phases;
  if (marks?.some(p => p.incomplete)) return;
  if (!joined) return marks?.map(mark => ({
    id: mark.id, work: phaseWork(mark), required: mark.required, stage: phaseStage(mark), finished: mark.done,
  }));
  if (!completePlan(joined, spec)) return;
  const docs = inputs.prDocs.get(spec) ?? inputs.plans.prs(spec);
  return joined.phases.map(phase => ({ ...joinedCoverage(phase, docs), required: marks?.find(p => p.id === phase.id)?.required }));
}
