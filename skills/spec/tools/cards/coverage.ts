import { hasBoardBanner } from "../plan/banner";
import { optionalSpec } from "../core/spec-folders";
import type { WorkKind } from "../core/work-kind";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { PrDoc } from "../plan/docs/pr-doc";
import { phaseStage } from "../plan/phase-stage";
import type { PlanSource } from "../plan/read-plans";
import { coveredPhases, type CoveredPhase } from "./attention";

import { phaseComplete } from "../plan/state-source";

function phaseWork(phase: { work?: WorkKind; code: boolean }): WorkKind | undefined {
  return phase.work ?? (phase.code ? "code" : undefined);
}

export function joinedCoverage(phase: PhaseDoc, docs: readonly PrDoc[] | undefined): CoveredPhase {
  const stage = phaseStage(phase, docs, false);
  return { id: phase.id, stage, finished: phaseComplete(phase), ...(phase.retired && { retired: true }), work: phase.retired ? undefined : phaseWork(phase) };
}

function coverageOf(projectDir: string, plans: PlanSource, name: string): CoveredPhase[] {
  const joined = plans.joined(name);
  if (joined) {
    const docs = plans.prs(name);
    return joined.phases.map(phase => joinedCoverage(phase, docs));
  }
  const spec = optionalSpec(projectDir, name);
  if (!spec || typeof spec === "string") return [];
  const state = plans.state(spec);
  if (hasBoardBanner(state.fileProgress ?? "")) return [];
  return state.phases.map(phase => ({
    id: phase.id, stage: phase.done ? "merged" : "open", finished: phase.done,
    work: phase.entry === undefined ? undefined : phaseWork(phase),
  }));
}

export function openCoverWork(projectDir: string, plans: PlanSource) {
  const cache = new Map<string, CoveredPhase[]>();
  const phasesOf = (name: string) => {
    const phases = cache.get(name) ?? coverageOf(projectDir, plans, name);
    cache.set(name, phases);
    return phases;
  };
  return (refs: readonly string[]): WorkKind[] => {
    const covered = refs.flatMap(ref => coveredPhases(ref, phasesOf));
    return [...new Set(covered.flatMap(({ phase }) => !phase.finished && phase.work ? [phase.work] : []))];
  };
}
