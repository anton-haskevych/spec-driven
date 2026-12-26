import { stagesOf } from "../plan/work-left";
import type { PlanSource } from "../plan/read-plans";
import type { Git } from "../core/git";
import { phaseMerged } from "../plan/delivery-history";
import { awaitsRelease } from "../plan/live-candidates";
import type { JoinedPlan } from "../plan/state-source";
import { releaseChecks } from "../sync/release-observe";
import { fromHub } from "../workspaces/clone-hub";

interface Observation {
  head: string;
  number: number;
  reason: string;
}

export function releaseReasons(plan: JoinedPlan, checks: ReadonlyMap<string, Observation>) {
  return new Map(plan.phases.filter(phase => awaitsRelease(phase) && phaseMerged(phase)).map(phase => {
    const reasons = phase.merges?.flatMap(({ mergedSha, head, number, passedGate }) => {
      const seen = checks.get(mergedSha);
      if (!seen?.reason || seen.head !== head || seen.number !== number || (passedGate && seen.reason === `awaiting gate ${passedGate}`)) return [];
      return [`#${number} ${seen.reason.replace(/\s+/g, " ")}`];
    });
    return [phase.id, [...new Set(reasons)].join(" · ")];
  }));
}

function observations(git: Git, plan: JoinedPlan) {
  if (!plan.phases.some(awaitsRelease)) return new Map<string, string>();
  const stored = fromHub(git, (hub, project) => releaseChecks(hub, project));
  return releaseReasons(plan, stored?.ok ? stored.value : new Map());
}

export function observedReleases(git: Git, plan: JoinedPlan) {
  return [...observations(git, plan)].map(([id, reason]) => [`Phase ${id}`, "merged", reason].filter(Boolean).join(" · "));
}

export function statusEvidence(plans: PlanSource, name: string, git?: Git) {
  const plan = plans.joined(name);
  return { stages: stagesOf(name, plans), reasons: plan && git ? observations(git, plan) : undefined };
}
