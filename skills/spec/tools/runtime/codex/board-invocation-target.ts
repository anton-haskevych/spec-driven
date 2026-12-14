import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { samePhase } from "../../core/phase-title";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import type { BoardRequest } from "../../plan/instruction";
import type { JoinedPlan } from "../../plan/state-source";
import type { PairedPlan } from "./paired-plan";

export type { BoardRequest } from "../../plan/instruction";

function line(value: unknown): value is string {
  return typeof value === "string" && terminalWord(value) && !!value.trim() && value === value.trim();
}

export function validRequest(input: unknown): input is BoardRequest {
  if (!isRecord(input) || !line(input.spec) || !SPEC_NAME.test(input.spec)) return false;
  const { action, spec, task, text, phase, title, to } = input;
  const source = line(input.from) ? { from: input.from } : {};
  switch (action) {
    case "join": return isDeepStrictEqual(input, { action, spec });
    case "edit": return line(task) && line(text) && isDeepStrictEqual(input, { action, spec, task, text, ...source });
    case "drop": return line(task) && isDeepStrictEqual(input, { action, spec, task, ...source });
    case "move": return line(task) && line(to) && isDeepStrictEqual(input, { action, spec, task, to, ...source });
    case "add": return line(phase) && line(text) && isDeepStrictEqual(input, { action, spec, phase, text });
    case "rename": return line(phase) && line(title) && isDeepStrictEqual(input, { action, spec, phase, title });
    case "add-dependency":
    case "remove-dependency": {
      const { prerequisite } = input;
      return line(phase) && line(prerequisite) && phase !== prerequisite
        && isDeepStrictEqual(input, { action, spec, phase, prerequisite });
    }
    default: return false;
  }
}

function only<T>(items: T[]) {
  return items.length === 1 ? items[0] : undefined;
}

function scopedPhase(plan: JoinedPlan, name: string) {
  return only(plan.phases.filter(p => samePhase(p.id, name) || p.title === name));
}

function scopedTask(plan: JoinedPlan, from: string, selector: string) {
  const source = scopedPhase(plan, from);
  if (!source) return;
  const chosen = only(source.tasks.filter(t => t.id === selector || t.text === selector));
  if (!chosen || plan.phases.some(p => p !== source && p.tasks.some(t => t.id === selector || t.id === chosen.id))) return;
  return { phase: source.id, task: chosen.id };
}

export function resolveEdit(request: Exclude<BoardRequest, { action: "join" }>, plan: JoinedPlan,
  generation: string, expectedTip: string): PairedPlan | undefined {
  const { spec, action } = request;
  if (spec !== plan.spec.name) return;
  const board = { action: "plan", generation, expectedTip } as const;
  const phaseNamed = (title: string) => only(plan.phases.filter(p => p.title === title))?.id;
  if (action === "add-dependency" || action === "remove-dependency") {
    const phase = only(plan.phases.filter(p => p.title === request.phase));
    const prerequisite = phaseNamed(request.prerequisite);
    if (!phase || !prerequisite || samePhase(phase.id, prerequisite)) return;
    const matches = phase.needs.filter(ref => samePhase(ref, prerequisite));
    const add = action === "add-dependency";
    if (add ? matches.length > 0 : only(matches) !== prerequisite) return;
    const needs = add ? [...phase.needs, prerequisite] : phase.needs.filter(ref => ref !== prerequisite);
    return { ...board, command: "set", intent: { spec, phase: phase.id, fields: { needs } } };
  }
  if (action === "add" || action === "rename") {
    const phase = phaseNamed(request.phase);
    if (!phase) return;
    return action === "add"
      ? { ...board, command: "task", intent: { spec, phase, action, texts: [request.text] } }
      : { ...board, command: "set", intent: { spec, phase, fields: { title: request.title } } };
  }
  const found = request.from === undefined
    ? only(plan.phases.flatMap(p => p.tasks.flatMap(t => t.text === request.task ? [{ phase: p.id, task: t.id }] : [])))
    : scopedTask(plan, request.from, request.task);
  if (!found) return;
  const { phase, task } = found;
  if (action === "move") {
    const to = request.from === undefined ? phaseNamed(request.to) : scopedPhase(plan, request.to)?.id;
    if (request.from !== undefined && to && samePhase(phase, to)) return;
    return to ? { ...board, command: "move", intent: { spec, from: phase, to, tasks: [task] } } : undefined;
  }
  return { ...board, command: "task", intent: action === "edit"
    ? { spec, phase, action, task, text: request.text } : { spec, phase, action, task } };
}
