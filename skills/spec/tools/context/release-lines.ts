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

export function releaseLines(plan: JoinedPlan, checks: ReadonlyMap<string, Observation>): string[] {
  return plan.phases.filter(phase => awaitsRelease(phase) && phaseMerged(phase)).map(phase => {
    const reasons = phase.merges?.flatMap(({ mergedSha, head, number, passedGate }) => {
      const seen = checks.get(mergedSha);
      if (!seen?.reason || seen.head !== head || seen.number !== number || (passedGate && seen.reason === `awaiting gate ${passedGate}`)) return [];
      return [`#${number} ${seen.reason.replace(/\s+/g, " ")}`];
    });
    return [`Phase ${phase.id}`, "merged", ...new Set(reasons)].join(" · ");
  });
}

export function observedReleases(git: Git, plan: JoinedPlan) {
  if (!plan.phases.some(awaitsRelease)) return [];
  const stored = fromHub(git, (hub, project) => releaseChecks(hub, project));
  return releaseLines(plan, stored?.ok ? stored.value : new Map());
}
