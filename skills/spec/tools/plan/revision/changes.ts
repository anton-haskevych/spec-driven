import { isDeepStrictEqual } from "node:util";
import { isPlainObject } from "../../record/document";
import { isGateItem } from "../../core/gate";
import { PLAN_INTENTS } from "../plan-intents";
import { addEdit } from "../ops/add";
import { moveEdit } from "../ops/move";
import { setEdit } from "../ops/set";
import { splitEdit } from "../ops/split";
import { taskEdit } from "../ops/task";
import type { JoinedPlan } from "../state-source";

function decode<T>(reader: { read(args: Record<string, unknown>): T | undefined }, args: Record<string, unknown>) {
  const intent = reader.read(args);
  if (!intent || !isDeepStrictEqual(args, intent)) throw Error("Invalid fields in revision");
  return intent;
}

function edit(plan: JoinedPlan, name: string, body: Record<string, unknown>) {
  const spec = plan.spec.name;
  const args = { ...body, spec };
  switch (name) {
    case "addPhase": return addEdit(decode(PLAN_INTENTS.addWork, { tasks: [], edges: {}, ...args }))(plan);
    case "setPhase": return setEdit(decode(PLAN_INTENTS.set, args))(plan);
    case "splitPhase": {
      const split = decode(PLAN_INTENTS.split, args);
      if (!split.titles.length || split.titles.length !== split.items.length) throw Error("Supply one task list for each split");
      return splitEdit(split)(plan);
    }
    case "changeTask": {
      const task = decode(PLAN_INTENTS.task, args);
      if (task.action !== "add") {
        const current = plan.phases.find(p => p.id === task.phase)?.tasks.find(t => t.id === task.task);
        if (!current || current.gate || isGateItem(current.text)) throw Error("Missing source task or protected approval " + task.task);
      }
      return taskEdit(task)(plan);
    }
    case "moveTasks":
    case "moveRemainingTasks": return move(plan, name, body);
    default: throw Error("Unknown revision operation " + name);
  }
}

function move(plan: JoinedPlan, name: string, body: Record<string, unknown>) {
  const { fromPhase, toPhase, ...rest } = body;
  const from = plan.phases.find(p => p.id === fromPhase);
  if (!from || fromPhase === toPhase) throw Error("Expected distinct source and destination phases");
  const remaining = from.tasks.filter(t => !t.done).map(t => t.id);
  const args = name === "moveRemainingTasks" ? { tasks: remaining } : rest;
  if (name === "moveRemainingTasks" && Object.keys(rest).length) throw Error("Unexpected move fields");
  const intent = decode(PLAN_INTENTS.move, { ...args, spec: plan.spec.name, from: fromPhase, to: toPhase });
  if (intent.tasks.some(id => !remaining.includes(id)) || new Set(intent.tasks).size !== intent.tasks.length)
    throw Error("Expected unique open tasks in source " + from.id);
  return moveEdit(intent)(plan);
}

export function applyEdit(plan: JoinedPlan, change: unknown): JoinedPlan {
  if (!isPlainObject(change) || Object.keys(change).length !== 1) throw Error("Expected one operation per change");
  const [name] = Object.keys(change);
  const body = name && change[name];
  if (!name || !isPlainObject(body) || "spec" in body) throw Error("Invalid revision operation");
  const result = edit(plan, name, body);
  if ("refused" in result) throw Error(result.refused);
  if ("unchanged" in result) return plan;
  const { phases } = result;
  return { ...plan, spec: { ...plan.spec, phases: phases.map(p => p.id) }, phases };
}
