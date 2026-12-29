import { isGateItem } from "../../core/gate";
import type { PhaseDoc, Task } from "./phase-doc";

// `<phase>.<n>`, n past every id with that prefix anywhere in the spec: a task moved out keeps its id.
export function newTasks(phases: readonly PhaseDoc[], phaseId: string, texts: readonly string[]): Task[] {
  const prefix = `${phaseId}.`;
  const used = phases.flatMap(phase => [...phase.tasks.map(task => task.id), ...phase.transferred ?? []]).filter(id => id.startsWith(prefix));
  const last = Math.max(0, ...used.map((id) => Number(id.slice(prefix.length))).filter(Number.isInteger));
  return texts.map((text, index) => ({ id: `${prefix}${last + index + 1}`, text, done: false, ...(isGateItem(text) ? { gate: true } : {}) }));
}
