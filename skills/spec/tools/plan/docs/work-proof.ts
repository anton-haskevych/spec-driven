import { approvalTask } from "../../core/gate";
import type { PhaseDoc } from "./phase-doc";

interface WorkProof {
  id: string;
  code: boolean;
  deployed?: boolean | string;
  merges?: readonly unknown[];
  tasks: readonly { done: boolean; text: string; gate?: boolean }[];
}

export function conversionProblem(before: WorkProof, code: boolean) {
  if (code === before.code) return;
  if (before.merges?.length) return `phase ${before.id} has merged code; its kind stays code`;
  if (before.deployed) return `phase ${before.id} has already shipped`;
  if (before.tasks.some(t => t.done && !approvalTask(t))) return `phase ${before.id} has completed work whose evidence must stay with it`;
}

export function proofProblems(before: readonly PhaseDoc[], after: readonly PhaseDoc[]): string[] {
  const problems: string[] = [];
  for (const phase of before) {
    const next = after.find(p => p.id === phase.id);
    if (!next) continue;
    const problem = conversionProblem(phase, next.code);
    if (problem) problems.push(problem);
    for (const task of phase.tasks) {
      if (!task.done) continue;
      const target = after.find(p => p.tasks.some(t => t.id === task.id));
      if (target && target.id !== phase.id && (phase.code !== target.code || approvalTask(task) || phase.merges?.length))
        problems.push(`completed task ${task.id} must keep its original proof in phase ${phase.id}`);
    }
  }
  return problems;
}

export function requiresCommitNow(before: readonly PhaseDoc[], after: readonly PhaseDoc[]) {
  const evidence = new Set(before.filter(p => !p.code).flatMap(p => p.tasks.filter(t => !t.done).map(t => t.id)));
  return after.some(p => p.code && p.tasks.some(t => !t.done && !approvalTask(t) && evidence.has(t.id)));
}
