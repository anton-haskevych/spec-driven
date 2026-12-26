import { approvalTask, DESIGN_MOVE, pendingDesign } from "../../core/gate";
import { proofProblems } from "../docs/work-proof";
import { aboutOf } from "../../questions/question-doc";
import type { PhaseDoc } from "../docs/phase-doc";
import type { JoinedPlan } from "../state-source";

// What one phase command can't do safely alone. A revision moves a task, its question and its waits together.
export function editProblems(plan: JoinedPlan, after: readonly PhaseDoc[]): string[] {
  return [...proofProblems(plan.phases, after), ...strandedQuestions(plan, after), ...lostApprovals(plan.phases, after), ...plan.phases.flatMap((phase) => deployedProblem(phase, after.find(({ id }) => id === phase.id)))];
}

function strandedQuestions({ spec, phases, questions = [] }: JoinedPlan, after: readonly PhaseDoc[]): string[] {
  const holds = (list: readonly PhaseDoc[], phase: string, task: string) => list.some((each) => each.id === phase && each.tasks.some(({ id }) => id === task));
  return questions.flatMap(({ id, about, answer }) => {
    const target = aboutOf(about);
    if (!target?.task || !holds(phases, target.phase, target.task) || holds(after, target.phase, target.task)) return [];
    if (answer) return [`${id} answered ${target.task} in phase ${target.phase}; keep them together`];
    return [`${id} still asks about ${target.task} in phase ${target.phase}; answer it first, or move both with plan revise ${spec.name}`];
  });
}

// Open work may leave a deployed phase, which is how a contradiction is repaired. Nothing new may join it.
export function deployedProblem(before: PhaseDoc, after: PhaseDoc | undefined): string[] {
  if (!before.deployed || !after) return [];
  const same = after.tasks.every((task) => before.tasks.some((old) => old.id === task.id && old.text === task.text));
  const kept = before.tasks.every((task) => !task.done || after.tasks.some(({ id }) => id === task.id));
  return same && kept ? [] : [`phase ${before.id} is deployed, so its work stays as recorded; add a follow-up with phase add --after ${before.id}`];
}

function lostApprovals(before: readonly PhaseDoc[], after: readonly PhaseDoc[]): string[] {
  return before.flatMap(phase => {
    const next = after.find(p => phase.id === p.id);
    if (pendingDesign(phase, phase.tasks) && phase.tasks.some(task =>
      !task.done && after.some(p => p.id !== phase.id && p.tasks.some(t => t.id === task.id)))) return [DESIGN_MOVE];
    return phase.tasks.filter(approvalTask).flatMap(task => {
      const dest = after.find(p => p.tasks.some(t => t.id === task.id && approvalTask(t) && t.text === task.text));
      const split = dest && !before.some(p => p.id === dest.id);
      if (dest && (dest === next || split) && (!phase.gate || dest.gate === phase.gate)) return [];
      return [`keep approval ${task.id} with its work or use plan revise`];
    });
  });
}
