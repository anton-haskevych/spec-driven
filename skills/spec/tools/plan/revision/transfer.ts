import { reconcileReasons } from "./reasons";
import { isPlainObject } from "../../record/document";
import { aboutOf, aboutPhase, nextQuestionId } from "../../questions/question-doc";
import { normalizedRef, phasesInRef } from "../../core/phase-ref";
import { isGateItem } from "../../core/gate";
import { newTasks } from "../docs/new-tasks";
import type { JoinedPlan } from "../state-source";
import type { PhaseDoc, Task } from "../docs/phase-doc";
import type { Placed } from "../ops/placed";
import { applyEdit } from "./changes";

export type Plans = Map<string, JoinedPlan>;

export function within(plans: Plans, name: unknown) {
  const plan = typeof name === "string" && plans.get(name);
  if (!plan) throw Error(String(name) + " outside authorized plans");
  return plan;
}

function active(plan: JoinedPlan, id: unknown, leaving = false) {
  const phase = plan.phases.find(p => p.id === id && !p.retired);
  if (!phase || (phase.deployed && !leaving)) throw Error("Expected an active phase in " + plan.spec.name + ": " + String(id));
  return phase;
}

function relocate(from: JoinedPlan, source: PhaseDoc, task: Task, to: JoinedPlan, target: PhaseDoc, id: string) {
  if (task.gate || isGateItem(task.text)) {
    if (target.gate && target.gate !== source.gate) throw Error("Incompatible approval requirements");
    if (source.gate) target.gate = source.gate;
  }
  const about = aboutPhase(from.spec.name, source.id, task.id);
  for (const q of from.questions ?? []) {
    if (q.about !== about) continue;
    if (q.answer) throw Error("Cannot transfer answered approval " + about);
    const next = aboutPhase(to.spec.name, target.id, id);
    if (from.spec.name === to.spec.name) q.about = next;
    else {
      from.questions = from.questions?.filter(other => other !== q);
      const questions = to.questions ??= [];
      questions.push({ ...q, id: nextQuestionId(questions), about: next });
    }
  }
}

function transfer(from: JoinedPlan, to: JoinedPlan, body: Record<string, unknown>) {
  const source = active(from, body.fromPhase, true);
  const target = active(to, body.toPhase);
  const open = source.tasks.filter(t => !t.done);
  const ids = body.tasks;
  if (Object.keys(body).some(key => !["fromPhase", "toPhase", "toSpec", "fromSpec", "tasks"].includes(key))
    || !Array.isArray(ids) || !ids.length || ids.length !== new Set(ids).size) throw Error("Invalid transfer");
  for (const id of ids) {
    const task = open.find(t => t.id === id);
    if (!task) throw Error("Task missing from source");
    const [fresh] = newTasks(to.phases, target.id, [task.text]);
    if (!fresh) throw Error("Cannot allocate task");
    const origin = task.origin ?? aboutPhase(from.spec.name, source.id, task.id);
    relocate(from, source, task, to, target, fresh.id);
    target.tasks.push({ ...task, id: fresh.id, origin });
    (source.transferred ??= []).push(task.id);
    source.tasks = source.tasks.filter(t => t !== task);
  }
}

function retire(plans: Plans, plan: JoinedPlan, body: Record<string, unknown>) {
  const source = active(plan, body.phase);
  const { reason, replacedBy } = body;
  if (typeof reason !== "string" || !reason.trim() || source.tasks.some(t => !t.done || t.unpushed)
    || source.parks?.some(p => !p.answer) || source.handoff) throw Error("Retirement needs a reason and disposition of remaining work");
  if (replacedBy !== undefined) {
    if (typeof replacedBy !== "string") throw Error("Invalid replacement");
    const [name, id] = replacedBy.includes("#") ? replacedBy.split("#") : [plan.spec.name, replacedBy];
    if (active(within(plans, name), id) === source) throw Error("Cannot replace a phase with itself");
  }
  source.retired = { reason, ...(replacedBy ? { replacedBy } : {}) };
  if (plan.spec.preferredOrder) plan.spec.preferredOrder = plan.spec.preferredOrder.map(group => group.filter(id => id !== source.id)).filter(g => g.length);
}

function redirect(plans: Plans, plan: JoinedPlan, phase: PhaseDoc, key: "needs" | "needsMerged" | "needsDeployed" | "sameFilesAs", raw: string): string[] {
  const whole = plans.get(raw);
  if (whole && whole !== plan) {
    const moved = whole.phases.filter(p => p.retired?.replacedBy?.includes("#"));
    if (!moved.length) return [raw];
    const remaining = whole.phases.some(p => !p.retired) ? [raw] : [];
    return [...remaining, ...moved.flatMap(p => redirect(plans, plan, phase, key, raw + "#" + p.id))];
  }
  const [name, ref] = raw.includes("#") ? raw.split("#") : [plan.spec.name, raw];
  const origin = name && plans.get(name);
  if (!origin || !ref) return [raw];
  const ids = phasesInRef(ref, origin.spec.phases);
  const sources = origin.phases.filter(p => ids.includes(p.id));
  if (!sources.some(p => p.retired)) return [raw];
  return sources.flatMap(p => {
    if (p.retired && !p.retired.replacedBy) throw Error("Unresolved consumer " + plan.spec.name + "#" + phase.id);
    const next = p.retired?.replacedBy ?? p.id;
    const [target, id] = next.includes("#") ? next.split("#") : [origin.spec.name, next];
    if (!id || !target) throw Error("Invalid replacement " + next);
    if (p.retired) active(within(plans, target), id);
    if (target === plan.spec.name && phase.id === id) {
      if (key === "needsMerged" || key === "needsDeployed" || !p.retired) throw Error("Cannot remove a self dependency");
      return [];
    }
    if (target !== plan.spec.name && key === "sameFilesAs") throw Error("Resolve shared files explicitly");
    return [target === plan.spec.name ? id : target + "#" + id];
  });
}

function finish(plans: Plans, plan: JoinedPlan, original: JoinedPlan) {
  const open = new Set<string>();
  for (const q of plan.questions ?? []) {
    if (q.answer) continue;
    const target = aboutOf(q.about);
    if (!target || target.spec !== plan.spec.name || open.has(target.phase)) throw Error("Conflicting open questions");
    const phase = active(plan, target.phase);
    if (target.task && !phase.tasks.some(t => t.id === target.task && !t.done)) throw Error("Unresolved question " + q.id);
    open.add(phase.id);
  }
  for (const p of plan.phases) {
    if (p.retired) continue;
    const redirects = new Map<string, string[]>();
    for (const key of ["needs", "needsMerged", "needsDeployed", "sameFilesAs"] as const) {
      const refs = p[key];
      if (refs) p[key] = [...new Set(refs.flatMap(raw => {
        const ref = normalizedRef(raw);
        const replacements = redirect(plans, plan, p, key, ref);
        if (key !== "sameFilesAs") redirects.set(ref, replacements);
        return replacements;
      }))];
    }
    reconcileReasons(plans, plan.spec.name, p, redirects, original.phases.find(old => old.id === p.id)?.why);
  }
}

function checkDisposition(before: Plans, next: Plans) {
  for (const [name, plan] of before) {
    const result = within(next, name);
    for (const source of plan.phases.filter(p => !p.retired)) {
      const retired = result.phases.find(p => p.id === source.id)?.retired;
      if (!retired) continue;
      const open = source.tasks.filter(t => !t.done);
      if (open.length && !retired.replacedBy) throw Error("Missing disposition for " + source.id);
      if (!retired.replacedBy) continue;
      const [target, id] = retired.replacedBy.includes("#") ? retired.replacedBy.split("#") : [name, retired.replacedBy];
      const destination = active(within(next, target), id);
      for (const task of open) {
        const origin = task.origin ?? aboutPhase(name, source.id, task.id);
        const replacement = destination.tasks.find(t => target === name ? t.id === task.id : t.origin === origin);
        if (!replacement || replacement.done || replacement.text !== task.text)
          throw Error("Unresolved disposition for " + name + "#" + source.id + ":" + task.id);
      }
    }
  }
}

// One operation, on plans that may be changed. New phases get the places given, or the next free ones.
export function applyChange(plans: Plans, spec: string, change: unknown, places?: Placed[]) {
  const { name, body } = operationOf(change);
  const { fromSpec = spec, toSpec = fromSpec, ...args } = body;
  const from = within(plans, fromSpec);
  if (name === "retirePhase") return retire(plans, from, args);
  if (fromSpec !== toSpec && name === "moveTasks") return transfer(from, within(plans, toSpec), body);
  if (fromSpec !== toSpec) throw Error("Invalid destination");
  const updated = applyEdit(from, name, args, places);
  for (const before of from.phases) for (const task of before.tasks) {
    const after = updated.phases.find(p => p.id !== before.id && p.tasks.some(t => t.id === task.id));
    if (after) relocate(from, before, task, updated, after, task.id);
  }
  plans.set(from.spec.name, updated);
}

export function operationOf(change: unknown) {
  if (!isPlainObject(change) || Object.keys(change).length !== 1) throw Error("Expected one edit");
  const [name] = Object.keys(change), body = name && change[name];
  if (!name || !isPlainObject(body)) throw Error("Expected edit fields");
  return { name, body };
}

// What only the whole of it can say: where the work of retired phases went, and who waits for them.
export function settlePlans(before: Plans, next: Plans) {
  checkDisposition(before, next);
  for (const plan of next.values()) finish(next, plan, within(before, plan.spec.name));
}
