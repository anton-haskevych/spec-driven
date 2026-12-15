import type { RuntimeBoardInputs } from "../../../board/load";
import { prBranch } from "../../../plan/docs/pr-doc";
import { HOLD_LABEL } from "../../../pr/actions/hold";
import { questionRows } from "../../../questions/list";
import { aboutOf } from "../../../questions/question-doc";
import { openQuestions, type ManagedWorldSample } from "./managed-world";
import { reviewBlocked } from "./managed-world-offers";
import type { WorkerHandle } from "../../../crew/worker-ownership";

export function prBlock(inputs: RuntimeBoardInputs, { reservation: { target, heldPr: pin, cwd } }: WorkerHandle) {
  const { spec, id } = target;
  const { record } = inputs.plans;
  const plan = inputs.plans.joined(spec);
  if (!pin || !plan || record.kind !== "read" || !record.live) return "board evidence unavailable";
  const questions = openQuestions(record.view, plan, questionRows(record.view, true));
  if (!questions) return "unverified questions";
  const group = plan.phases.filter(p => p.pr === id);
  if (questions.some(q => {
    const phase = aboutOf(q.about)?.phase;
    return !phase || group.some(p => p.id === phase);
  })) return "unanswered question";
  const branch = prBranch(spec, id);
  const rows = inputs.prs !== "local" && inputs.prs.ok ? inputs.prs.value.filter(p => p.number === pin.number) : [];
  const [row] = rows;
  if (rows.length !== 1 || !row || row.branch !== branch || row.headRefOid !== pin.head
    || !inputs.worktrees.some(t => t.path === cwd && t.branch === branch && t.head === pin.head)) return "PR head changed or unavailable";
  if (row.state === "CLOSED") return "PR closed without merge";
  if (pin.auto && row.labels?.some(label => label.toLowerCase() === HOLD_LABEL)) return HOLD_LABEL;
  if (row.review === "changes-requested" || row.review === "review-required") return row.review;
  if (pin.auto && row.state === "OPEN" && row.review !== "approved") return "waiting for approval on the current head";
}

export function reviewHold(sample: ManagedWorldSample, handle: WorkerHandle) {
  const { target, heldPr: pin } = handle.reservation;
  const tree = sample.checkouts[0];
  const pr = tree?.pr;
  const blocked = prBlock(sample.inputs, handle);
  if (blocked) return blocked;
  if (sample.state !== "running" || sample.noLaunch) return "crew paused";
  if (sample.run.unanswered.some(q => q.spec === target.spec)) return "unanswered question";
  if (!pin || !pr || pr.number !== pin.number || pr.headRefOid !== pin.head || pr.checksHead !== pin.head)
    return "PR head or checks changed";
  if (reviewBlocked(pr) || !pr.reviewThreads || !Number.isSafeInteger(pr.reviewThreads.total)
    || pr.reviewThreads.total < 0) return "review threads unresolved or unknown";
  if (pr.deployment !== "clear" || tree.deployGate !== pin.deployGate) return "deployment requirements changed";
  if (pin.auto && (tree.auto !== pin.auto || (sample.inputs.nodes.get(target.spec)?.meta.ship ?? sample.projectShip) !== "auto"))
    return "ship policy changed";
  if (!pin.auto && pr.state !== "OPEN") return "review hold";
}
