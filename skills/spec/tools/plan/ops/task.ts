import type { PhaseDoc, Task } from "../docs/phase-doc";
import type { JoinedPlan } from "../state-source";
import { findPhaseDoc, type Edit, type PlanChange } from "./change";
import { listIds } from "./id-list";
import { newTasks } from "../docs/new-tasks";
import { findTask } from "./tick";
import type { TaskRequest } from "../../phases/task";
import { lostRequests, type Requests } from "../requested";

// `phase` is only where to look first: a task keeps its id when it moves.
export type TaskIntent = { spec: string } & TaskRequest;

// The same for a spec whose guide names results that the user asked for.
export type CoveredTaskIntent = TaskIntent & { requested: Requests };

export function coveredTaskEdit({ requested, ...intent }: CoveredTaskIntent): (plan: JoinedPlan) => Edit<PlanChange> {
  return (plan) => {
    const change = taskEdit(intent)(plan), lost = "phases" in change && lostRequests({ requests: requested }, plan.phases, change.phases);
    return lost ? { refused: lost } : change;
  };
}

export function taskEdit(intent: TaskIntent): (plan: JoinedPlan) => Edit<PlanChange> {
  return (plan) => {
    if (intent.action === "add") return added(plan, intent.phase, intent.texts);
    const found = findTask(plan, intent.phase, intent.task);
    if (!found) return { refused: `no task ${intent.task} in ${plan.spec.name}` };
    const { phase, task } = found;
    if (task.done) return { refused: `${task.id} is done; a done task stays as the record of the work` };
    if (intent.action === "edit" && task.text === intent.text) return { unchanged: `task: ${task.id} already reads "${task.text}"` };
    if (intent.ifText !== undefined && (phase.id !== intent.phase || task.text !== intent.ifText))
      return { refused: `Task ${task.id} changed since review. Phase ${phase.id} now says "${task.text}". ` +
        (intent.action === "edit" ? `The proposed wording is "${intent.text}".` : `The proposed removal was for "${intent.ifText}".`) };
    const tasks = intent.action === "edit" ? phase.tasks.map((each) => (each.id === task.id ? { ...each, text: intent.text } : each)) : phase.tasks.filter((each) => each.id !== task.id);
    const said = intent.action === "edit" ? `${task.id} reworded` : `dropped ${task.id}`;
    return { phases: withTasks(plan, phase, tasks), line: (version) => `task: phase ${phase.id} · ${said} (plan v${version})` };
  };
}

function added(plan: JoinedPlan, phaseId: string, texts: readonly string[]): Edit<PlanChange> {
  const phase = findPhaseDoc(plan, phaseId);
  if (typeof phase === "string") return { refused: phase };
  const fresh = newTasks(plan.phases, phase.id, texts);
  return {
    phases: withTasks(plan, phase, [...phase.tasks, ...fresh]),
    line: (version) => `task: phase ${phase.id} · added ${listIds(fresh.map((each) => each.id))} (plan v${version})`,
  };
}

function withTasks(plan: JoinedPlan, phase: PhaseDoc, tasks: Task[]): PhaseDoc[] {
  return plan.phases.map((each) => (each.id === phase.id ? { ...phase, tasks } : each));
}
