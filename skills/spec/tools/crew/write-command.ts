import { parseArgs } from "node:util";
import { prClaimId } from "../claims/pr-claim";
import { normalizePhaseHint } from "../context/request";
import { resolveSpec } from "../core/spec-folders";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import { findTask } from "../plan/ops/tick";
import type { PlanSource } from "../plan/read-plans";
import { phasesOnBranch, pickGroup, specLayout, type SpecLayout } from "../pr/groups";
import { parsePrNumber } from "../pr/resolve";
import { aboutOf } from "../questions/question-doc";
import { specOfBranch } from "../trees/naming";
import type { WriteCommand } from "./released-refusal";

export type SavedPlans = Pick<PlanSource, "state" | "joined">;

const text = { type: "string" } as const;
const FLAGS = { evidence: text, recommend: text, file: text, method: text, "how-to-review": text, "if-version": text } as const;

const PHASE_ACTIONS = ["tick", "note", "park", "unpark"];
const PR_ACTIONS = ["open", "hold", "rerun", "merge"];
const SPEC_COMMANDS = ["merge-back", "publish-docs", "resolve-docs"];
const QUESTION_ID = /^q[1-9]\d*$/;

// `branch` is what a PR number, or no target at all, stands for. It needs GitHub, so the caller reads it first.
export type Target =
  | { kind: "phase"; spec: string; phase: string; task?: string }
  | { kind: "question"; spec: string; question: string }
  | { kind: "pr"; number?: number }
  | { kind: "group"; spec: string; group?: string }
  | { kind: "spec"; spec?: string }
  | { kind: "folder" };

// `finish` isn't refused itself, because whoever lost the work still ends their session with it. This is what it would write.
export const firstWriteOf = (args: readonly string[]): readonly string[] => args[0] === "finish" ? ["publish-docs", ...args.slice(1, 2)] : args;

export function writeTarget(args: readonly string[]): Target | undefined {
  const { positionals } = parseArgs({ args: [...args], options: FLAGS, strict: false, allowPositionals: true });
  const [name = "", action = "", spec, id, third] = positionals;
  if (name === "push") return { kind: "folder" };
  if (SPEC_COMMANDS.includes(name)) return { kind: "spec", ...(action && { spec: action }) };
  if (name === "pr" && PR_ACTIONS.includes(action)) {
    const number = spec === undefined ? undefined : parsePrNumber(spec);
    if (spec !== undefined && number === undefined) return { kind: "group", spec, group: id };
    return { kind: "pr", number };
  }
  if (!spec || !id) return;
  if (name === "question" && action === "answer" && QUESTION_ID.test(id)) return { kind: "question", spec, question: id };
  const phase = (name === "claim" && action === "take") || (name === "phase" && PHASE_ACTIONS.includes(action))
    || (name === "question" && (action === "ask" || action === "answer"));
  return phase ? { kind: "phase", spec, phase: normalizePhaseHint(id), ...(action === "tick" && { task: third }) } : undefined;
}

function layoutOf(plans: SavedPlans, cwd: string, spec: string) {
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string") return;
  const state = plans.state(folder);
  return { state, layout: specLayout(state, plans.joined(spec)?.spec.specBranch) };
}

const groupIds = (group: string, phases: readonly { id: string }[]) => [prClaimId(group), ...phases.map(phase => phase.id)];

function groupOn(layout: SpecLayout, branch: string): string | undefined {
  if (layout.finalPr?.head === branch) return DEFAULT_PR_GROUP;
  return [...layout.groups].find(([, group]) => group.branch === branch)?.[0];
}

// The ids a command changes. A tick can close a task that lives in another phase than the one it names.
export function writeCommand(target: Target, plans: SavedPlans, cwd: string, branch?: string): WriteCommand {
  switch (target.kind) {
    case "folder": return { kind: "folder" };
    case "spec": return { kind: "spec", spec: target.spec };
    case "phase": {
      const { spec, phase, task } = target;
      const plan = task ? plans.joined(spec) : undefined;
      const home = plan && task ? findTask(plan, phase, task)?.phase.id : undefined;
      return { kind: "phase", spec, ids: home ? [phase, home] : [phase] };
    }
    case "question": {
      const question = plans.joined(target.spec)?.questions?.find(q => q.id === target.question);
      const phase = question && aboutOf(question.about)?.phase;
      return { kind: "phase", spec: target.spec, ...(phase && { ids: [phase] }) };
    }
    case "group": {
      const found = layoutOf(plans, cwd, target.spec);
      const group = found && pickGroup(found.state, target.group, found.layout);
      return { kind: "pr", spec: target.spec, ...(group?.ok && { ids: groupIds(group.value.name ?? DEFAULT_PR_GROUP, group.value.phases) }) };
    }
    case "pr": {
      const spec = branch && specOfBranch(branch);
      const layout = spec ? layoutOf(plans, cwd, spec)?.layout : undefined;
      const group = layout && branch && groupOn(layout, branch);
      if (!spec) return { kind: "pr" };
      return { kind: "pr", spec, ...(layout && branch && group && { ids: groupIds(group, phasesOnBranch(layout, branch)) }) };
    }
  }
}
