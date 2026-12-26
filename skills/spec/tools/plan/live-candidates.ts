import { fullCommit } from "../core/commit";
import { LIVE_LAYOUT, currentSpecLayout } from "../record/layout";
import type { RecordOp } from "../record/plan-writes";
import { specDocPath } from "./kinds";
import type { RecordView } from "../record/view";
import { phaseMerged } from "./delivery-history";
import type { PhaseMerge } from "./docs/delivery-doc";
import type { PhaseDoc } from "./docs/phase-doc";
import { readWritablePlan, type JoinedPlan } from "./state-source";

export interface ReleaseCandidate {
  spec: string;
  phase: string;
  merges: PhaseMerge[];
}

export function tracksReleases({ spec }: JoinedPlan): boolean {
  return currentSpecLayout(spec.layout) && [undefined, "prep", "draft", "in-progress", "active"].includes(spec.status);
}

export function openPlans(view: RecordView): JoinedPlan[] {
  return view.paths().flatMap(path => {
    const name = /^specs\/([^/]+)\/spec\.json$/.exec(path)?.[1];
    const plan = name && readWritablePlan(view, name);
    return plan && tracksReleases(plan) ? [plan] : [];
  });
}

export function awaitsRelease(phase: PhaseDoc): boolean {
  return phase.code && !phase.retired && !phase.deployed && phase.tasks.length > 0 && phase.tasks.every(task => task.done && !task.unpushed);
}

export function releaseCandidates(view: RecordView): ReleaseCandidate[] {
  return openPlans(view).flatMap(({ spec, phases }) => phases.flatMap(phase => {
    if (!awaitsRelease(phase) || !phaseMerged(phase) || !phase.merges?.length) return [];
    const tasks = new Set(phase.tasks.map(task => task.id));
    const valid = phase.merges.every(merge => fullCommit(merge.head) && fullCommit(merge.mergedSha)
      && merge.tasks.length && merge.tasks.every(id => tasks.has(id)));
    return valid && tasks.size === phase.tasks.length ? [{ spec: spec.name, phase: phase.id, merges: phase.merges }] : [];
  }));
}

export function protectTracking(view: RecordView, names: Iterable<string>, ops: RecordOp[]): void {
  for (const name of new Set(names)) {
    const plan = readWritablePlan(view, name);
    if (!plan || !tracksReleases(plan) || plan.spec.layout >= LIVE_LAYOUT || !plan.phases.some(awaitsRelease)) continue;
    if (plan.spec.release && !plan.spec.release.sealed) continue;
    const path = specDocPath(name);
    const existing = ops.find(op => op.path === path);
    if (existing?.op === "update") existing.patch.layout = LIVE_LAYOUT;
    else ops.push({ op: "update", path, patch: { layout: LIVE_LAYOUT } });
  }
}
