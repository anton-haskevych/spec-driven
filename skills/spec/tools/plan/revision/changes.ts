import { isDeepStrictEqual } from "node:util";
import { isGateItem } from "../../core/gate";
import { PLAN_INTENTS } from "../plan-intents";
import { addEdit } from "../ops/add";
import { moveEdit } from "../ops/move";
import { setEdit } from "../ops/set";
import { splitEdit, takeTasks } from "../ops/split";
import { taskEdit } from "../ops/task";
import { findPhaseDoc } from "../ops/change";
import type { Placed } from "../ops/placed";
import type { JoinedPlan } from "../state-source";

function decode<T>(reader: { read(args: Record<string, unknown>): T | undefined }, args: Record<string, unknown>) {
  const intent = reader.read(args);
  if (!intent || !isDeepStrictEqual(args, intent)) throw Error("Invalid fields in revision");
  return intent;
}

function edit(plan: JoinedPlan, name: string, body: Record<string, unknown>, at?: Placed[]) {
  const spec = plan.spec.name, args = { ...body, spec };
  switch (name) {
    case "addPhase": return addEdit({ ...decode(PLAN_INTENTS.addWork, { tasks: [], edges: {}, ...args }), at: at?.[0] })(plan);
    case "setPhase": return setEdit(decode(PLAN_INTENTS.set, args))(plan);
    case "splitPhase": return splitEdit({ ...decode(PLAN_INTENTS.splitWork, args), at })(plan);
    case "changeTask": {
      const task = decode(PLAN_INTENTS.task, args);
      const current = task.action !== "add" && plan.phases.flatMap(p => p.tasks).find(t => t.id === task.task);
      if (current && (current.gate || isGateItem(current.text))) throw Error("Protected approval " + current.id);
      return taskEdit(task)(plan);
    }
    case "moveTasks": {
      const { fromPhase, toPhase, ...rest } = body;
      return moveEdit(decode(PLAN_INTENTS.move, { ...rest, spec, from: fromPhase, to: toPhase }))(plan);
    }
    default: throw Error("Unknown revision operation " + name);
  }
}

// Somebody else has the number that a new phase was given.
export class PlaceTaken extends Error {
  constructor(reason: string, readonly taken: string[]) { super(reason); }
}

export function applyEdit(plan: JoinedPlan, name: string, body: Record<string, unknown>, at?: Placed[]): JoinedPlan {
  if ("spec" in body) throw Error("Invalid revision operation");
  const result = edit(plan, name, body, at);
  if ("refused" in result) throw result.taken ? new PlaceTaken(result.refused, result.taken) : Error(result.refused);
  if ("unchanged" in result) return plan;
  const { phases } = result;
  return { ...plan, spec: { ...plan.spec, phases: phases.map(p => p.id) }, phases };
}

const openIn = (plan: JoinedPlan, id: unknown) => plan.phases.find(p => p.id === id)?.tasks.filter(t => !t.done).map(t => t.id) ?? [];

// The words of a draft as they are meant on the plan its author looks at: which tasks "the remaining ones" or "#2" are.
export function bound(plan: JoinedPlan, name: string, body: Record<string, unknown>): { name: string; body: Record<string, unknown> } {
  switch (name) {
    case "splitPhase": {
      const { titles, items, id } = decode(PLAN_INTENTS.split, { ...body, spec: plan.spec.name });
      if (!titles.length || titles.length !== items.length) throw Error("Supply one task list for each split");
      const phase = findPhaseDoc(plan, id), tasks = typeof phase === "string" ? phase : takeTasks(phase, items);
      if (typeof tasks === "string") throw Error(tasks);
      return { name, body: { ...body, items: tasks.map(part => part.map(t => t.id)) } };
    }
    case "moveRemainingTasks":
    case "moveTasks": {
      const { fromPhase, toPhase, toSpec = plan.spec.name, tasks } = body, open = openIn(plan, fromPhase), ids = name === "moveTasks" ? tasks : open;
      if (toSpec === plan.spec.name && (fromPhase === toPhase || !plan.phases.some(p => p.id === fromPhase))) throw Error("Expected distinct source and destination phases");
      if (name !== "moveTasks" && tasks !== undefined) throw Error("Unexpected move fields");
      if (!Array.isArray(ids) || ids.some(id => !open.includes(id)) || new Set(ids).size !== ids.length) throw Error("Expected unique open tasks in source " + String(fromPhase));
      return { name: "moveTasks", body: { ...body, tasks: ids } };
    }
    case "changeTask": {
      if (body.action !== "add" && !plan.phases.find(p => p.id === body.phase)?.tasks.some(t => t.id === body.task)) throw Error("Missing source task or protected approval " + String(body.task));
      return { name, body };
    }
    default: return { name, body };
  }
}
