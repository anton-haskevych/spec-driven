import { mayPush, type Push } from "../crew/rules/release-hold";
import type { PushHold } from "../publish/push";
import type { RecordView } from "../record/view";
import { sharedBranchSpec } from "../trees/naming";
import { deliveryBranch } from "./docs/pr-doc";
import { isArchivedPr, readSpecPrDocs } from "./pr-sync";
import type { ReleaseRead } from "./release-request";
import { readJoinedPlan } from "./state-source";

// For a queued change: the board it is about to be written on was just fetched. Whoever sends it isn't who made it.
// Its commit is checked for keys by whoever sends it (sync/sender-ports.ts).
export function pushGateOn(view: RecordView): (branch: string) => PushHold | undefined {
  return (branch) => {
    const spec = sharedBranchSpec(branch);
    const plan = spec === undefined ? undefined : readJoinedPlan(view, spec);
    return plan && holdOn({ plan, docs: readSpecPrDocs(view, plan.spec.name), release: plan.spec.release }, branch, () => "other");
  };
}

export function holdOn({ plan, docs, release }: ReleaseRead, branch: string, who: () => Push["who"]): PushHold | undefined {
  if (!plan) {
    if (release !== "unread") return undefined;
    const answer = mayPush(release, { branch, who: "other" });
    return answer === "yes" ? undefined : answer;
  }
  const { name, specBranch } = plan.spec;
  const shared = specBranch && deliveryBranch(name, specBranch);
  const shipped = docs.find((doc) => isArchivedPr(doc) && doc.branch === branch);
  if (shared && shared !== branch && shipped)
    return { reason: `${branch} ended with PR #${shipped.number}. ${name} goes on at ${shared}: bring the work there from your lane with merge-back ${name}`, movedTo: shared };
  if (!release || (release === "unread" && branch !== shared && branch !== plan.spec.release?.sealed?.branch)) return undefined;
  const answer = mayPush(release, { branch, who: who() });
  return answer === "yes" ? undefined : answer;
}
