import { parseArgs } from "node:util";
import { boardLine, treeAheadLine } from "../../context/board-lines";
import { gitAt } from "../../core/git";
import { isGateItem } from "../../core/gate";
import { parkOf } from "../../core/park";
import { resolveSpec, type SpecFolder } from "../../core/spec-folders";
import { diskReader, type PhaseState } from "../../core/spec-state";
import { loadNodes } from "../../graph/nodes";
import type { SpecNode } from "../../graph/nodes";
import type { SpecState } from "../../core/spec-state";
import { refsToPhase } from "../../phases/review-refs";
import { approvalOf } from "../../questions/gate";
import { aboutOf } from "../../questions/question-doc";
import { phaseNeeds, readySet } from "../../ready/ready-set";
import { hasBoardBanner } from "../banner";
import { recordViewOf } from "../../record/read";
import type { Task } from "../docs/phase-doc";
import { entryTasks } from "../entry-tasks";
import { questionsFolder } from "../kinds";
import { planWriteProblem, readPlansAt, type PlanReadDeps, type PlanSource } from "../read-plans";
import type { JoinedPlan } from "../state-source";
import { readAssignments } from "./assignments";
import { fileHistory, restoreIds } from "./history";

export async function showPlan(root: string, name: string, args: string[], deps: PlanReadDeps,
  preview: (plans: PlanSource) => Promise<string>) {
  const usage = "usage: plan show <spec> [--phase <id>] [--json]";
  let options;
  try {
    options = parseArgs({ args, options: { phase: { type: "string" }, json: { type: "boolean" } } }).values;
  } catch { return usage; }
  const folder = resolveSpec(root, name);
  if (typeof folder === "string") return "plan: " + folder;
  const plans = readPlansAt(root, deps, new Date());
  const problem = sourceProblem(root, plans, name);
  if (problem) return "plan: " + problem;
  const view = planView(root, folder, plans, deps, options.phase);
  if (!view.phases.length && !view.history.length) return "plan: no " + (options.phase ? "phase " + options.phase : "phases") + " in " + name;
  const readiness = await preview(plans);
  return options.json ? JSON.stringify({ ...view, readiness }) : render(view) + "\n" + readiness;
}

export function sourceProblem(root: string, plans: PlanSource, name: string) {
  const problem = planWriteProblem(root, plans, name);
  if (problem) return problem;
  const joined = plans.joined(name);
  if (!joined) return;
  const paths = recordViewOf(plans.record)?.paths() ?? [];
  const questions = joined.questions ?? [];
  if (paths.filter(path => path.startsWith(questionsFolder(name))).length !== questions.length)
    return "Unreadable questions for " + name;
  for (const q of questions) {
    const target = aboutOf(q.about);
    const phase = joined.phases.find(p => p.id === target?.phase);
    if (!target || target.spec !== name || !phase || (target.task && !phase.tasks.some(t => t.id === target.task)))
      return "Conflicting question target " + q.about;
  }
}

function phaseTasks(phase: PhaseState, plan?: JoinedPlan, history?: JoinedPlan["phases"]) {
  const fileTasks = (): Task[] => entryTasks(phase.entry ?? "").map((item, i) => ({ ...item, id: phase.id + "." + (i + 1) }));
  const previous = history?.find(p => p.id === phase.id);
  const tasks = plan?.phases.find(p => p.id === phase.id)?.tasks ?? (previous ? restoreIds({ ...previous, tasks: fileTasks() }, history).tasks : fileTasks());
  return tasks.map(task => {
    const approval = task.gate || isGateItem(task.text)
      ? task.done || (plan && approvalOf(plan, phase.id, task.id)) ? "approved" : "pending"
      : undefined;
    return { ...task, approval };
  });
}

export function wholeSpecRefs(name: string, nodes: Map<string, SpecNode>, state: (spec: SpecFolder) => SpecState) {
  const refs: string[] = [];
  for (const [other, node] of nodes) {
    if (other === name) continue;
    for (const p of state(node.spec).phases) {
      if (p.edges.needs.includes(name)) refs.push(other + " Phase " + p.id + " needs " + name);
      if (p.edges.needsDeployed.includes(name)) refs.push(other + " Phase " + p.id + " needs-deployed " + name);
    }
    if (node.relations.some(r => r.type === "needs" && r.target === name && !r.phases))
      refs.push(other + " CLAUDE.md needs " + name);
  }
  return refs;
}

function planView(root: string, folder: SpecFolder, plans: PlanSource, deps: PlanReadDeps, selected?: string) {
  const { name } = folder;
  const plan = plans.joined(name);
  const state = plans.state(folder);
  const stored = !plan ? fileHistory(diskReader(folder.dir)) : undefined;
  const nodes = loadNodes(root, plans);
  const { waiting } = readySet(state, nodes);
  const { rows, warnings } = readAssignments(gitAt(root, deps.runner));
  const ahead = plan && treeAheadLine(plan, diskReader(folder.dir), true);
  if (ahead) warnings.push(ahead);
  const states = new Map([[name, state]]);
  for (const { spec } of nodes.values()) {
    if (spec.name === name) continue;
    if (!plans.isJoined(spec.name) && hasBoardBanner(diskReader(spec.dir)("progress.md") ?? "")) {
      warnings.push("Unavailable board references from " + spec.name);
      nodes.delete(spec.name);
    } else states.set(spec.name, plans.state(spec));
  }
  const stateFor = (spec: SpecFolder) => states.get(spec.name) ?? plans.state(spec);
  const whole = wholeSpecRefs(name, nodes, stateFor);
  const phases = state.phases.filter(p => !selected || p.id === selected).map(phase => {
    const tasks = phaseTasks(phase, plan, stored?.phases);
    const incoming = refsToPhase(state, phase.id, nodes, stateFor);
    state.phases.forEach((p, index) => {
      if (!p.edges.declared && phaseNeeds(state, p, index).includes(phase.id)) incoming.push("Phase " + p.id + " follows " + phase.id);
    });
    incoming.push(...whole);
    return {
      id: phase.id, title: phase.name, done: phase.done, gate: phase.gate, edges: phase.edges,
      blockers: waiting.find(w => w.phase === phase)?.reasons ?? [], incoming,
      assignments: rows.filter(r => r.spec === name && r.phase === phase.id).map(r => r.holder),
      question: parkOf(state.inFlight ?? [], phase.id)?.question,
      approvals: tasks.flatMap(t => t.approval ? [t.id + " " + t.approval] : []),
      open: tasks.filter(t => !t.done).length, tasks: selected ? tasks : undefined,
    };
  });
  const history = (plan?.phases ?? stored?.phases)?.filter(p => p.retired && (!selected || selected === p.id))
    .map(p => ({ id: p.id, ...p.retired, tasks: selected ? p.tasks : undefined })) ?? [];
  return { name, source: boardLine(plans.record, plan, plans.pending) ?? "checkout files", preferredOrder: state.preferredOrder,
    planVersion: plan?.spec.planVersion ?? stored?.version ?? 1, warnings, phases, history };
}

function render(view: ReturnType<typeof planView>) {
  const order = view.preferredOrder?.map(group => group.join(" = ")).join(" then ");
  return [view.name + " · " + view.source + (order ? " · preferred " + order : ""), ...view.warnings, ...view.history.map(h => h.id + " retired · " + h.reason), ...view.phases.map(p => [
    p.id + " " + p.title, p.done ? "done" : p.open + " open", ...p.blockers, ...p.assignments, ...p.approvals,
    p.question, ...p.incoming, ...p.tasks?.map(t => "\n  " + t.id + " " + (t.done ? "[x] " : "[ ] ") + t.text) ?? [],
  ].filter(Boolean).join(" · "))].join("\n");
}
