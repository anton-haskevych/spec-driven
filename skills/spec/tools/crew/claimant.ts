import type { Claim } from "../claims/store";
import { prClaimGroup } from "../claims/pr-claim";
import { launchTitle } from "../launch/title";
import { appOf } from "../runtime/identity";
import { isSession, type Work, type Worker } from "./rules/crews";

export function claimedWork(project: string, { spec, phase }: Pick<Claim, "spec" | "phase">): Work {
  const group = prClaimGroup(phase);
  return { project, spec, ...(group === undefined ? { kind: "execute", target: phase } : { kind: "babysit", target: group }) };
}

// The session behind a claim as a worker. One that took its phase before the hub, or without a place, has no row.
export function claimantOf(workers: readonly Worker[], project: string, claim: Pick<Claim, "spec" | "phase" | "sessionId" | "workspace">): Worker {
  const { spec, phase, sessionId, workspace } = claim;
  const known = workers.findLast((worker) => worker.project === project && isSession(worker, sessionId));
  const work = claimedWork(project, claim);
  return known ?? { id: `claim ${spec} ${phase}`, ...work, title: launchTitle(spec, work.kind, work.target), host: appOf(sessionId), session: sessionId, cwd: workspace, state: "ended", madeAt: 0 };
}
