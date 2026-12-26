import type { PhaseState } from "../core/spec-state";
import type { PrDoc } from "./docs/pr-doc";
import { phaseStage } from "./phase-stage";
import { phaseComplete, type JoinedPlan } from "./state-source";

export function openFollowUp(phase: PhaseState, ids: readonly string[] | undefined): boolean {
  return !!ids?.includes(phase.id) && !phase.done && (phase.work === "ask" || phase.work === "check");
}

export function remainingWork(plan: JoinedPlan, docs: readonly PrDoc[] | undefined) {
  return plan.phases.flatMap(p => {
    if (p.retired || phaseComplete(p)) return [];
    const stage = phaseStage(p, docs, false);
    const kind = stage === "merged" ? "awaiting release" : stage === "built" ? "awaiting merge" : p.work ?? (p.code ? "code" : "no code");
    return [kind + " " + p.id + " — " + p.title];
  });
}
