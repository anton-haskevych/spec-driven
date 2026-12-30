import { isPlainObject } from "../../record/document";
import type { Placed } from "../ops/placed";
import { bound } from "./changes";
import { applyChange, operationOf, settlePlans, within, type Plans } from "./transfer";

// One operation of an agreed revision, in words that mean the same on every board: tasks by their ids, new phases with their
// numbers. It is what a saved revision keeps.
export interface Step {
  change: Record<string, unknown>;
  phases?: Placed[];
  // The ids its new tasks got. On another board they can be taken, and then what comes later follows the new ones.
  tasks?: string[];
}

export function bindSteps(before: Plans, spec: string, changes: readonly unknown[]): Step[] {
  const plans = structuredClone(before);
  return changes.map(change => {
    const { name, body } = operationOf(change), { fromSpec = spec } = body;
    const { name: means, body: agreed } = bound(within(plans, fromSpec), name, body), step = { change: { [means]: agreed } };
    return { ...step, ...made(plans, () => applyChange(plans, spec, step.change)) };
  });
}

// The steps on the plans as they are now. `left`: what they leave out, because those tasks were finished meanwhile.
export function applySteps(before: Plans, spec: string, steps: readonly Step[]) {
  const next = structuredClone(before), left: LeftOut[] = [], renamed = new Map<string, string>();
  for (const [index, step] of steps.entries()) {
    const { name, body } = operationOf(step.change), at = specsOf(spec, body);
    const { body: now, isEmpty } = withoutFinished(next, at.from, name, withNewIds(body, id => renamed.get(at.from + "#" + id) ?? id), left);
    if (isEmpty) continue;
    try {
      const { tasks } = made(next, () => applyChange(next, spec, { [name]: now }, step.phases));
      for (const [n, id] of tasks?.entries() ?? []) if (step.tasks?.[n] && step.tasks[n] !== id) renamed.set(at.to + "#" + step.tasks[n], id);
    } catch (error) {
      if (error instanceof Error) error.message = `step ${index + 1} (${name}): ${error.message}`;
      throw error;
    }
  }
  settlePlans(before, next);
  return { next, left };
}

export interface LeftOut { spec: string; phase: string; text: string }

const specsOf = (spec: string, { fromSpec = spec, toSpec = fromSpec }: Record<string, unknown>) => ({ from: String(fromSpec), to: String(toSpec) });

// What only exists since then.
function made(plans: Plans, work: () => void): Pick<Step, "phases" | "tasks"> {
  const had = new Map([...plans].map(([name, { phases }]) => [name, { phases: new Set(phases.map(p => p.id)), tasks: new Set(phases.flatMap(p => p.tasks.map(t => t.id))) }]));
  work();
  const phases = [...plans].flatMap(([name, plan]) => plan.phases.filter(p => !had.get(name)!.phases.has(p.id)).map(({ id, file }) => ({ id, file })));
  const tasks = [...plans].flatMap(([name, plan]) => plan.phases.flatMap(p => p.tasks.map(t => t.id)).filter(id => !had.get(name)!.tasks.has(id)));
  return { ...(phases.length && { phases }), ...(tasks.length && { tasks }) };
}

function withNewIds(body: Record<string, unknown>, now: (id: string) => string) {
  const follow = (value: unknown): unknown => typeof value === "string" ? now(value) : Array.isArray(value) ? value.map(follow) : value;
  return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, ["tasks", "task", "items"].includes(key) ? follow(value) : value]));
}

// A finished task stays where it was finished, as the record of the work.
function withoutFinished(plans: Plans, spec: string, name: string, body: Record<string, unknown>, left: LeftOut[]) {
  const homes = new Map(within(plans, spec).phases.flatMap(phase => phase.tasks.filter(t => t.done).map(t => [t.id, phase.id])));
  const isOpen = (what: string) => (id: unknown) => {
    const phase = homes.get(String(id));
    if (phase !== undefined) left.push({ spec, phase, text: `${String(id)} was finished meanwhile, so ${what} in phase ${phase}` });
    return phase === undefined;
  };
  const ids = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
  if (name === "moveTasks" && ids(body.tasks).length) {
    const tasks = ids(body.tasks).filter(isOpen("it stays"));
    return { body: { ...body, tasks }, isEmpty: !tasks.length };
  }
  if (name === "splitPhase") return { body: { ...body, items: ids(body.items).map(part => ids(part).filter(isOpen("it stays"))) }, isEmpty: false };
  if (name === "changeTask" && body.action !== "add") return { body, isEmpty: !isOpen(body.action === "edit" ? "it keeps its words" : "it was not dropped and stays")(body.task) };
  return { body, isEmpty: false };
}

export function readSteps(value: unknown): Step[] | undefined {
  if (!Array.isArray(value)) return;
  const strings = (list: unknown) => list === undefined || (Array.isArray(list) && list.every(each => typeof each === "string"));
  const places = (list: unknown) => list === undefined || (Array.isArray(list) && list.every(each => isPlainObject(each) && typeof each.id === "string" && typeof each.file === "string"));
  return value.every(step => isPlainObject(step) && isPlainObject(step.change) && strings(step.tasks) && places(step.phases)) ? value : undefined;
}
