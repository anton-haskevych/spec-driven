import { proofProblems } from "../docs/work-proof";
import { aboutOf } from "../../questions/question-doc";
import type { PhaseDoc } from "../docs/phase-doc";
import type { JoinedPlan } from "../state-source";

// What one phase command can't do safely alone. A revision moves a task, its question and its waits together.
export function editProblems(plan: JoinedPlan, after: readonly PhaseDoc[]): string[] {
  return [...proofProblems(plan.phases, after), ...strandedQuestions(plan, after), ...plan.phases.flatMap((phase) => deployedProblem(phase, after.find(({ id }) => id === phase.id)))];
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
