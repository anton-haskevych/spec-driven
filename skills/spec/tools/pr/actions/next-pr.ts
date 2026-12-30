import { gitAncestry } from "../../plan/git-ancestry";
import type { Git } from "../../core/git";
import { phasesToShip, unprovenShipped } from "../../plan/delivery-history";
import type { PrDoc } from "../../plan/docs/pr-doc";
import type { JoinedPlan } from "../../plan/state-source";
import type { PrView } from "../checks/types";

export interface BranchShipment {
  spec: string;
  branch: string;
  base: string;
  // The phases a PR from this branch ships.
  phases: readonly { id: string }[];
  plan: JoinedPlan | undefined;
  docs: readonly PrDoc[] | undefined;
}

// A branch whose PR merged can carry a next one, for work finished since. The older merge has to be on its phases by
// then, because the new number takes over the group's PR document. Undefined: go ahead.
export function nextPrProblem(git: Git, ended: PrView, { spec, branch, base, phases, plan, docs = [] }: BranchShipment): string | undefined {
  const { number, state, mergeCommit, closedAt } = ended;
  if (state !== "MERGED" || !mergeCommit || !plan || !docs.some((doc) => doc.branch === branch && doc.number === number && doc.state === "merged"))
    return `reconcile ${state} PR #${number} before opening`;
  const own = plan.phases.filter(({ id }) => phases.some((phase) => phase.id === id));
  const left = phasesToShip(own, plan, docs);
  if (left.length === 0) return `PR #${number} carried everything on ${branch}`;
  const unproven = own.filter((phase) => unprovenShipped(phase, docs, closedAt)).map(({ id }) => id);
  if (unproven.length > 0)
    return `nothing proves that PR #${number} carried phase ${unproven.join(", ")}, and a new PR would hide it. Give the new work a PR group of its own: phase set ${spec} ${left.map(({ id }) => id).join("|")} --pr <group>`;
  if (!gitAncestry(git)(mergeCommit, "HEAD")) return `${branch} lacks the merge of PR #${number}. Merge origin/${base} into it, then run pr open again`;
  return undefined;
}
