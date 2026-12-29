import type { CheckboxCount } from "./progress";

interface DoneFlag {
  done: boolean;
}

// The one task-count rule: tick, split, the doctor, the packs and the record all count this way.
export function countTasks(tasks: readonly DoneFlag[]): CheckboxCount {
  const checked = tasks.filter((task) => task.done).length;
  return { checked, unchecked: tasks.length - checked };
}

export function allTasksDone(count: CheckboxCount): boolean {
  return count.checked > 0 && count.unchecked === 0;
}
