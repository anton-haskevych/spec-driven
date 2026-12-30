import { phaseWork } from "../core/work-kind";
import type { PhaseState } from "../core/spec-state";
import type { PrDoc } from "./docs/pr-doc";
import { remainingLabel, workOrder } from "./work-left";
import { phaseStage } from "./phase-stage";
import { phaseComplete, type JoinedPlan } from "./state-source";

export function openFollowUp(phase: PhaseState, ids: readonly string[] | undefined): boolean {
  return !!ids?.includes(phase.id) && !phase.done && (phase.work === "ask" || phase.work === "check");
}

export function remainingWork(plan: JoinedPlan, docs: readonly PrDoc[] | undefined) {
  return plan.phases.flatMap(p => {
    if (p.retired || phaseComplete(p)) return [];
    const stage = phaseStage(p, docs, false);
    const label = remainingLabel(stage, phaseWork(p));
    return [{ label, phase: p }];
  }).sort((a, b) => workOrder(a.label) - workOrder(b.label))
    .map(({ label, phase }) => label + " " + phase.id + " — " + phase.title);
}
