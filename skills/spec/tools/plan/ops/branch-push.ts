import { isGateItem } from "../../core/gate";
import type { RecordPlan } from "../../record/write";
import type { BranchPush, LanePusher } from "../docs/branch-push";
import { prGroupOf } from "../docs/pr-doc";
import { specDocPath } from "../kinds";
import { phaseDocDone, readWritablePlan, type JoinedPlan } from "../state-source";

export interface BranchPushIntent {
  spec: string;
  // Names the branch: the next one is cut from another commit, so a late replay can't land on it.
  cutFrom: string;
  from: string;
  to: string;
  by: { lane: string; phase?: string } | "sitter";
}

export function branchPushPlan({ spec, cutFrom, from, to, by }: BranchPushIntent): RecordPlan {
  return (view) => {
    const plan = readWritablePlan(view, spec);
    if (!plan) return { refused: `${spec} is not on the board` };
    const branch = plan.spec.specBranch;
    const saved = branch?.pushes ?? [];
    if (branch?.cutFrom !== cutFrom || saved.some((push) => push.from === from && push.to === to)) return { unchanged: true };
    const push: BranchPush = { from, to, by: by === "sitter" ? by : asPushed(plan, by) };
    return {
      ops: [{ op: "update", path: specDocPath(spec), patch: { specBranch: { pushes: [...saved, push] } } }],
      message: `record: ${by === "sitter" ? "the PR's worker" : `lane ${by.lane}`} moved ${spec}'s branch to ${to.slice(0, 7)}`,
    };
  };
}

function asPushed(plan: JoinedPlan, by: { lane: string; phase?: string }): LanePusher {
  const open = plan.phases.filter((phase) => phase.code && !phase.retired && prGroupOf(phase) === by.lane && !phaseDocDone(phase));
  const named = plan.spec.specBranch?.pushes?.flatMap((push) => (push.by === "sitter" ? [] : [push.by.phase])) ?? [];
  const beside = open.filter((phase) => phase.id !== by.phase && (phase.handoff || named.includes(phase.id) || phase.tasks.some((task) => task.done)));
  return {
    ...by,
    ...(open.some((phase) => phase.id === by.phase && phase.tasks.some((task) => !task.done && !task.gate && !isGateItem(task.text))) && { unfinished: true as const }),
    ...(beside.length > 0 && { beside: beside.map((phase) => phase.id) }),
  };
}
