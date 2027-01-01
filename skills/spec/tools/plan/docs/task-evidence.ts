import type { Task } from "./phase-doc";

// A code tick records `<sha> on origin/<branch>[ · note]` (plan/record-tick.ts); join records a bare sha.
const LEADING_SHA = /^([0-9a-f]{7,40})(?:\s|$)/;

// The commit a phase's work last reached origin with: the newest done task whose evidence starts with a sha.
export function recordedCommit(tasks: readonly Task[]): string | undefined {
  return tasks
    .filter((task) => task.done)
    .map(taskCommit)
    .findLast((sha) => sha !== undefined);
}

// The branch its commit was ticked on.
export function taskBranch(task: Pick<Task, "evidence">): string | undefined {
  return /\bon origin\/(\S+)/.exec(task.evidence ?? "")?.[1];
}

export function taskCommit(task: Pick<Task, "evidence">): string | undefined {
  return LEADING_SHA.exec(task.evidence ?? "")?.[1];
}
