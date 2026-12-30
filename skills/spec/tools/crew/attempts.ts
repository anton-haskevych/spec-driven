import { worksApart } from "../core/work-kind";
import type { Closing, Worker } from "./rules/crews";

// Ended workers in a row without progress before a phase is left alone.
export const TRIES = 2;

export type Attempt = Pick<Worker, "launch" | "closing">;

// How often one phase was tried since it last moved. Newest first. A try that says nothing is left out.
export function attemptsWithoutProgress(attempts: readonly Attempt[]): number {
  const telling = attempts.filter((attempt, i) => saysSomething(attempt, attempts.slice(i + 1)));
  const moved = telling.findIndex((attempt, i) => madeProgress(attempt, telling.slice(i + 1)));
  return moved < 0 ? telling.length : moved;
}

export const isWithoutCode = ({ launch }: Pick<Worker, "launch">): boolean => launch !== undefined && worksApart(launch);

function saysSomething(attempt: Attempt, older: readonly Attempt[]): boolean {
  const { closing = {} } = attempt;
  if (!isWithoutCode(attempt)) return closing.ownCommits !== undefined;
  return !closing.asked || finishedTask(closing, older);
}

// A commit of setup or a check can be the note about what is still open.
function madeProgress(attempt: Attempt, older: readonly Attempt[]): boolean {
  const { closing = {} } = attempt;
  return finishedTask(closing, older) || (!isWithoutCode(attempt) && (closing.ownCommits ?? 0) > 0);
}

// The older tries are asked too, because a worker that was woken again still has the time of its first launch.
function finishedTask({ doneSinceLaunch, doneTasks }: Closing, older: readonly Attempt[]): boolean {
  const before = older.find(({ closing }) => closing?.doneTasks)?.closing?.doneTasks ?? [];
  return (doneSinceLaunch ?? doneTasks ?? []).some((id) => !before.includes(id));
}
