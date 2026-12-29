import { allTasksDone, countTasks } from "../../core/task-count";
import type { PhaseDoc } from "./phase-doc";

export function phaseDocDone(doc: PhaseDoc): boolean {
  return doc.deployed !== undefined || (!doc.tasks.some(t => t.unpushed) && allTasksDone(countTasks(doc.tasks)));
}
