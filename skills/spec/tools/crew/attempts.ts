import type { Closing } from "./rules/crews";

// Ended workers in a row without progress before a phase is left alone.
export const TRIES = 2;

// How often one phase was tried since it last moved. Newest first. One whose commits could not be read says nothing.
export function attemptsWithoutProgress(attempts: readonly Closing[]): number {
  const readable = attempts.filter(({ ownCommits }) => ownCommits !== undefined);
  const moved = readable.findIndex(({ ownCommits, doneTasks = [] }, i) => {
    const before = readable.slice(i + 1).find(older => older.doneTasks)?.doneTasks ?? [];
    return ownCommits! > 0 || doneTasks.some(id => !before.includes(id));
  });
  return moved < 0 ? readable.length : moved;
}
