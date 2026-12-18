import { isPlainObject } from "../../record/document";
import { aboutOf, aboutPhase, nextQuestionId } from "../../questions/question-doc";
import { phasesInRef } from "../../graph/relations";
import { isGateItem } from "../../core/gate";
import { newTasks } from "../ops/add";
import type { JoinedPlan } from "../state-source";
import type { PhaseDoc, Task } from "../docs/phase-doc";
import { applyEdit } from "./changes";

export type Plans = Map<string, JoinedPlan>;

function within(plans: Plans, name: unknown) {
  const plan = typeof name === "string" && plans.get(name);
  if (!plan) throw Error(String(name) + " outside authorized plans");
  return plan;
}

function active(plan: JoinedPlan, id: unknown) {
  const phase = plan.phases.find(p => p.id === id && !p.retired);
  if (!phase || phase.deployed) throw Error("Expected an active phase in " + plan.spec.name + ": " + String(id));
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

function transfer(from: JoinedPlan, to: JoinedPlan, body: Record<string, unknown>, all: boolean) {
  const source = active(from, body.fromPhase);
  const target = active(to, body.toPhase);
  const open = source.tasks.filter(t => !t.done);
  const ids = all ? open.map(t => t.id) : body.tasks;
  if (Object.keys(body).some(key => !["fromPhase", "toPhase", "toSpec", "fromSpec", ...all ? [] : ["tasks"]].includes(key))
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
}

function redirect(plans: Plans, plan: JoinedPlan, phase: PhaseDoc, key: "needs" | "needsDeployed" | "sameFilesAs", raw: string) {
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
      if (key === "needsDeployed") throw Error("Cannot remove a deployment wait");
      return [];
    }
    if (target !== plan.spec.name && key === "sameFilesAs") throw Error("Resolve shared files explicitly");
    return [target === plan.spec.name ? id : target + "#" + id];
  });
}

function finish(plans: Plans, plan: JoinedPlan) {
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
    for (const key of ["needs", "needsDeployed", "sameFilesAs"] as const) {
      const refs = p[key];
      if (refs) p[key] = [...new Set(refs.flatMap(ref => redirect(plans, plan, p, key, ref)))];
    }
  }
}

export function revise(plans: Plans, spec: string, changes: unknown[]) {
  const next = structuredClone(plans);
  for (const change of changes) {
    if (!isPlainObject(change) || Object.keys(change).length !== 1) throw Error("Expected one edit");
    const [name] = Object.keys(change);
    const body = name && change[name];
    if (!name || !isPlainObject(body)) throw Error("Expected edit fields");
    const { fromSpec = spec, toSpec = fromSpec, ...args } = body;
    const from = within(next, fromSpec);
    if (name === "retirePhase") retire(next, from, args);
    else if (fromSpec !== toSpec && ["moveRemainingTasks", "moveTasks"].includes(name))
      transfer(from, within(next, toSpec), body, name === "moveRemainingTasks");
    else {
      if (fromSpec !== toSpec) throw Error("Invalid destination");
      const updated = applyEdit(from, { [name]: args });
      for (const before of from.phases) for (const task of before.tasks) {
        const after = updated.phases.find(p => p.id !== before.id && p.tasks.some(t => t.id === task.id));
        if (after) relocate(from, before, task, updated, after, task.id);
      }
      next.set(from.spec.name, updated);
    }
  }
  for (const plan of next.values()) finish(next, plan);
  return next;
}
