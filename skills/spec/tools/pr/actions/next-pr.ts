import { contains, provenIn } from "../../core/contains-commit";
import type { Git } from "../../core/git";
import { phasesToShip, uncoveredTasks, unprovenShipped, type HeadEvidence } from "../../plan/delivery-history";
import { taskCommit } from "../../plan/docs/task-evidence";
import { gitMergeEvidence } from "../../plan/merge-evidence";
import { NO_PRS, specPrs, type SpecPrs } from "../../plan/spec-prs";
import type { JoinedPlan } from "../../plan/state-source";
import type { PrView } from "../checks/types";

export interface BranchShipment {
  spec: string;
  branch: string;
  // A crew's shared branch goes on under a new name, so placing a phase never restarts it.
  isShared: boolean;
  // The phases a PR from this branch ships.
  phases: readonly { id: string }[];
  plan: JoinedPlan | undefined;
  prs: SpecPrs | undefined;
}

// What is new since this PR was merged: commits that the branch has, and neither the PR nor the default branch. One that the branch
// lacks was rebased away long ago, and counts as shipped like everywhere else.
export function sinceMerged(git: Git, { headRefOid: head, baseRefName: base }: PrView): HeadEvidence {
  const isNew = (sha: string) => provenIn(git, "HEAD", sha) && contains(git, head, sha) === false && !provenIn(git, `refs/remotes/origin/${base}`, sha);
  return { inHead: (sha) => isNew(sha) ? "no" : "yes" };
}

// A branch whose PR merged can carry a next one, for work finished since. The older merge has to be on its phases by
// then, because the new number takes over the group's PR document. Undefined: go ahead.
export function nextPrProblem(git: Git, ended: PrView, { spec, branch, isShared, phases, plan, prs: known = NO_PRS }: BranchShipment): string | undefined {
  const { number, state, mergeCommit, headRefOid: head, baseRefName: base, closedAt } = ended;
  const prs = closedAt ? specPrs(known.docs, new Map([...known.mergedAt, [number, closedAt]])) : known;
  if (state !== "MERGED" || !mergeCommit || !plan || !prs.docs.some((doc) => doc.branch === branch && doc.number === number && doc.state === "merged"))
    return `reconcile ${state} PR #${number} before opening`;
  const own = plan.phases.filter(({ id }) => phases.some((phase) => phase.id === id)), merged = gitMergeEvidence(git, base), pr = { number, head };
  if (merged.inHead(head, pr) !== "yes") return `can't read what PR #${number} shipped (${head.slice(0, 7)}). Run pr open again`;
  const since = sinceMerged(git, ended), left = phasesToShip(own, plan, prs, since);
  const [first] = left;
  if (!first) return `PR #${number} carried everything on ${branch}`;
  const carried = own.filter((phase) => uncoveredTasks(phase).some((task) => task.done && !task.unpushed && merged.inHead(taskCommit(task) ?? "", pr) === "yes"));
  if (carried.length > 0)
    return `the board doesn't show yet that PR #${number} carried work of phase ${carried.map(({ id }) => id).join(", ")}, and a new PR would take the credit. Run pr open again`;
  const unproven = own.filter((phase) => unprovenShipped(phase, prs, since)).map(({ id }) => id);
  if (unproven.length > 0)
    return `nothing proves that PR #${number} carried phase ${unproven.join(", ")}, and a new PR would hide it. Give the new work a PR group of its own: phase set ${spec} ${left.map(({ id }) => id).join("|")} --pr <group>`;
  if (!provenIn(git, "HEAD", mergeCommit))
    return `${branch} lacks the merge of PR #${number}. ${isShared ? `The crew goes on with its next branch: crew continue --spec ${spec}` : `Place the phase again with trees place ${spec} ${first.id}, then run pr open again`}`;
  return undefined;
}
