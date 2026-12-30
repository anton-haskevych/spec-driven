import type { ClaimRow } from "../../claims/claim-row";
import { parseArgs } from "node:util";
import { boardLine, treeAheadLine } from "../../context/board-lines";
import { gitAt } from "../../core/git";
import { isGateItem } from "../../core/gate";
import { parkOf } from "../../core/park";
import { resolveSpec, type SpecFolder } from "../../core/spec-folders";
import { diskReader } from "../../core/spec-docs";
import type { PhaseState } from "../../core/spec-state";
import type { SpecNodes } from "../../graph/around";
import { loadSpecsAround, type LoadedSpecs } from "../../mainline/load-specs";
import { refsToPhase } from "../../phases/review-refs";
import { approvalOf } from "../../questions/gate";
import { phaseNeeds, readySet } from "../../ready/ready-set";
import type { Task } from "../docs/phase-doc";
import { entryTasks } from "../entry-tasks";
import { sourceProblem, type PlanReadDeps, type PlanSource } from "../read-plans";
import type { JoinedPlan } from "../state-source";
import { sameSession } from "../../runtime/identity";
import { readAssignments, type Assignment } from "./assignments";
import { fileHistory, restoreIds } from "./history";

export async function showPlan(root: string, name: string, args: string[], deps: PlanReadDeps,
  { plans, claims }: { plans: PlanSource; claims?: readonly ClaimRow[] }, preview: (nodes: SpecNodes) => Promise<string>) {
  const usage = "usage: plan show <spec> [--phase <id>] [--json]";
  let options;
  try {
    options = parseArgs({ args, options: { phase: { type: "string" }, json: { type: "boolean" } } }).values;
  } catch { return usage; }
  const folder = resolveSpec(root, name);
  if (typeof folder === "string") return "plan: " + folder;
  const problem = sourceProblem(root, plans, name);
  if (problem) return "plan: " + problem;
  const { nodes, offBoard } = loadSpecsAround(root, [name], plans, deps.runner);
  const view = planView(root, folder, plans, { nodes: new Map([...nodes].filter(([each]) => !offBoard.includes(each))), offBoard }, deps, options.phase, claims);
  if (!view.phases.length && !view.history.length) return "plan: no " + (options.phase ? "phase " + options.phase : "phases") + " in " + name;
  const readiness = await preview(nodes);
  return options.json ? JSON.stringify({ ...view, readiness }) : render(view) + "\n" + readiness;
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

function planView(root: string, folder: SpecFolder, plans: PlanSource, { nodes, offBoard }: Pick<LoadedSpecs, "nodes" | "offBoard">, deps: PlanReadDeps, selected?: string, claims?: readonly ClaimRow[]) {
  const { name } = folder;
  const plan = plans.joined(name);
  const state = plans.state(folder);
  const stored = !plan ? fileHistory(diskReader(folder.dir)) : undefined;
  const { waiting } = readySet(state, nodes);
  const { rows, warnings } = readAssignments(gitAt(root, deps.runner), claims);
  const ahead = plan && treeAheadLine(plan, diskReader(folder.dir), true);
  if (ahead) warnings.push(ahead);
  warnings.push(...offBoard.map(other => "Unavailable board references from " + other));
  const stateFor = plans.state;
  const whole = refsToPhase(state, undefined, nodes, stateFor);
  const phases = state.phases.filter(p => !selected || p.id === selected).map(phase => {
    const tasks = phaseTasks(phase, plan, stored?.phases);
    const incoming = refsToPhase(state, phase.id, nodes, stateFor);
    state.phases.forEach((p, index) => {
      if (!p.edges.declared && phaseNeeds(state, p, index).includes(phase.id)) incoming.push("Phase " + p.id + " follows " + phase.id);
    });
    incoming.push(...whole);
    return {
      id: phase.id, title: phase.name, work: phase.work, code: phase.code, why: phase.why, done: phase.done, gate: phase.gate, edges: phase.edges,
      blockers: waiting.find(w => w.phase === phase)?.reasons ?? [], incoming,
      assignments: assignmentLabels(rows.filter(r => r.spec === name && r.phase === phase.id)),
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

function assignmentLabels(rows: Assignment[]): string[] {
  return rows.flatMap(({ holder, kind, ref, person }) => {
    if (kind === "claim" || !ref) return [holder];
    const match = rows.find(claim => claim.kind === "claim" && claim.local && claim.ref
      && sameSession(ref, claim.ref) && (!person || person === claim.person));
    return match ? [] : [holder];
  });
}
