import { phaseWork } from "../core/work-kind";
import { phaseStage } from "../plan/phase-stage";
import { completePlan } from "../plan/state-source";
import { selectCards } from "../portfolio/cards";
import { cardAttention, type CardAttention, type CoveredPhase } from "../cards/attention";
import { hasFinishedStatus, isFinished } from "../graph/nodes";
import { SPEC_APP } from "../cards/source-doc";
import { originOf, readCards } from "../cards/read";
import { joinedCoverage } from "../cards/coverage";
import { recordViewOf } from "../record/read";
import type { BoardInputs } from "./inputs";

export function boardCards({ plans, cardFiles }: Pick<BoardInputs, "plans" | "cardFiles">, today: string) {
  const view = cardFiles?.boardOn === false ? undefined : recordViewOf(plans.record);
  const { backlog, unranked, warnings } = selectCards({ view, today, evidence: cardFiles?.evidence, files: cardFiles?.files ?? [], projectDir: cardFiles?.projectDir ?? "" });
  if (!backlog.length && !unranked.length) return {};
  if (!view && cardFiles?.boardOn) warnings.push("Board coverage unknown. Showing local files only.");
  const open = backlog.map(({ slug, title, priority, due }) => ({ slug, title, priority, due }));
  return { cards: { open, unranked, warnings } };
}

export function cardRows(inputs: Pick<BoardInputs, "plans" | "prDocs" | "nodes">): CardAttention[] {
  const view = recordViewOf(inputs.plans.record);
  if (!view) return [];
  return cardAttention(readCards(view), spec => coveredPhasesOf(inputs, spec), (id, spec) => {
    const node = inputs.nodes.get(spec);
    const origin = originOf(view, id);
    if (!node || hasFinishedStatus(node) || origin?.app !== SPEC_APP || origin.ref !== `${SPEC_APP}:${spec}`) return;
    return isFinished(node) ? "finished" : "waiting";
  });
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
