import { boardWaits, projectWaits } from "../wait-graph";
import { changedWaits } from "../../ready/work-waits";
import { proofProblems } from "../docs/work-proof";
import { isDeepStrictEqual } from "node:util";
import { gitAt } from "../../core/git";
import { treeAheadLine } from "../../context/board-lines";
import { resolveSpec, type SpecFolder } from "../../core/spec-folders";
import { diskReader } from "../../core/spec-docs";
import { blobVersion, isPlainObject } from "../../record/document";
import { recordViewOf } from "../../record/read";
import { readPhaseDoc } from "../docs/phase-doc";
import { shipAloneMoves } from "../docs/spec-branch-rules";
import { isGateItem } from "../../core/gate";
import { specPlanProblems } from "../docs/spec-plan";
import { planJoin } from "../join";
import { HISTORY } from "./history";
import { parkOf } from "../../core/park";
import { planChanges, phaseShapes } from "../plan-diff";
import { sourceProblem, readPlansAt, type PlanReadDeps, type PlanSource } from "../read-plans";
import type { JoinedPlan } from "../state-source";
import { readAssignments } from "./assignments";
import { deployedProblem } from "../ops/edit-guards";
import { movedApprovals } from "./approvals";
import { revise } from "./transfer";
import { preferredGroups } from "./priority";
import { loadNodes } from "../../graph/nodes";
import { refsToPhase } from "../../phases/review-refs";
import { wholeSpecRefs } from "./view";
import { checkout } from "./publication";
import { publicationFiles } from "./files";

function fromFiles(folder: SpecFolder, plans: PlanSource): JoinedPlan {
  const state = plans.state(folder);
  if (!state.hasProgress || state.phases.some(p => !p.entry)) throw Error("Incomplete file plan");
  const joined = planJoin({ spec: folder.name, base: { tree: "checkout", head: "", state },
    trees: [], onBase: () => true, joinedAt: "1970-01-01" });
  if ("refused" in joined) throw Error(joined.refused);
  const read = diskReader(folder.dir);
  if (read(HISTORY) !== undefined && !state.fileRevision) throw Error("Unreadable file history");
  const phases = joined.phases.map(phase => {
    const park = parkOf(state.inFlight ?? [], phase.id);
    if (park) phase.parks = [park];
    for (const task of phase.tasks) if (task.evidence === "") delete task.evidence;
    return phase;
  });
  return { spec: joined.spec, phases };
}

function snapshot(folder: SpecFolder, plans: PlanSource) {
  const joined = plans.joined(folder.name);
  const plan = joined ?? fromFiles(folder, plans);
  const read = diskReader(folder.dir);
  const files = ["progress.md", "CLAUDE.md", HISTORY, ...plan.phases.map(p => p.file)];
  const view = recordViewOf(plans.record);
  const versions = view?.paths().filter(p => p.startsWith("specs/" + folder.name + "/")).map(p => [p, view.version(p)]) ?? [];
  return { plan, source: joined ? "board" : "files", versions: Object.fromEntries(versions),
    files: Object.fromEntries(files.map(path => [path, blobVersion(read(path) ?? "")])) };
}

function validate(before: JoinedPlan, after: JoinedPlan, moved: ReadonlySet<string>) {
  const problems = [...proofProblems(before.phases, after.phases), ...specPlanProblems(after.spec, after.phases), ...shipAloneMoves(before.spec, before.phases, after.phases)];
  for (const phase of after.phases) problems.push(...readPhaseDoc(phase).problems);
  for (const phase of before.phases) {
    const revised = after.phases.find(p => p.id === phase.id);
    if (!revised) throw Error("Missing phase " + phase.id);
    if (before.spec.specBranch && revised.pr !== phase.pr) throw Error("PR layout is frozen");
    if (phase.gate && !revised.retired && revised.gate !== phase.gate && !moved.has(phase.id)) throw Error("Approval kind must be preserved");
    const onlyMovedOut = { ...revised, tasks: phase.tasks, transferred: phase.transferred };
    if (phase.deployed && (deployedProblem(phase, revised).length || !isDeepStrictEqual({ ...phase, transferred: phase.transferred }, onlyMovedOut))) throw Error("Cannot revise deployed work");
    if (!revised.retired && phase.gate && !moved.has(phase.id) && phase.tasks.some(t => t.gate || isGateItem(t.text)) &&
      !revised.tasks.some(t => t.gate || isGateItem(t.text))) throw Error("Retire or retain the remaining approval");
  }
  for (const phase of after.phases) {
    if (phase.tasks.some(t => /[\r\n]/.test(t.text)) || /[\r\n]/.test(phase.title)) throw Error("Expected single-line titles and tasks");
  }
  if (problems.length) throw Error(problems.join("; "));
}

function impact(before: JoinedPlan, after: JoinedPlan) {
  const affected = after.phases.flatMap(phase => {
    const prior = before.phases.find(p => p.id === phase.id);
    return isDeepStrictEqual(prior, phase) ? [] : [{ spec: before.spec.name, phase: phase.id, before: prior, after: phase }];
  });
  const summary = planChanges(phaseShapes(before), phaseShapes(after)).map(({ text }) => text);
  return { affected, summary: summary.length ? summary : affected.map(row => "changed phase " + row.phase) };
}

function readInput(root: string, plans: PlanSource, spec: string) {
  const folder = resolveSpec(root, spec);
  if (typeof folder === "string") throw Error(folder);
  const problem = sourceProblem(root, plans, spec);
  if (problem) throw Error(problem);
  const input = snapshot(folder, plans);
  if (input.source === "board") {
    const conflict = treeAheadLine(input.plan, diskReader(folder.dir), true);
    if (conflict) throw Error(conflict);
  }
  return { ...input, folder };
}

function readDraft(draft: unknown, spec: string, first: ReturnType<typeof readInput>) {
  if (!isPlainObject(draft) || !Array.isArray(draft.changes ?? []) || Object.keys(draft).some(k => !["changes", "planVersion", "preferredOrder"].includes(k)))
    throw Error("Expected changes and planVersion");
  if (draft.planVersion !== first.plan.spec.planVersion && (first.source === "board" || draft.planVersion !== undefined))
    throw Error("Plan version changed, read the current plan");
  return { changes: Array.isArray(draft.changes) ? draft.changes : [], order: draft.preferredOrder };
}

function setOrder(target: JoinedPlan, order: unknown) {
  if (order !== undefined) {
    if (!Array.isArray(order)) throw Error("Expected order groups");
    const problems: string[] = [];
    target.spec.preferredOrder = preferredGroups(order.map(group => group?.phases), target.phases.filter(p => !p.retired).map(p => p.id), problems);
    if (problems.length) throw Error(problems.join("; "));
  }
}

export function prepareRevision(root: string, spec: string, draft: unknown, deps: PlanReadDeps, also: string[] = [], plans = readPlansAt(root, deps, new Date())) {
  const inputs = [spec, ...also].map(name => readInput(root, plans, name));
  if (new Set([spec, ...also]).size !== inputs.length) throw Error("Duplicate revision scope");
  const { changes, order } = readDraft(draft, spec, inputs[0]!);
  const before = new Map(inputs.map(i => [i.folder.name, i.plan]));
  const after = revise(before, spec, changes);
  setOrder(after.get(spec)!, order);
  const nodes = loadNodes(root, plans);
  const effects = inputs.map(({ plan, folder }) => {
    const next = after.get(folder.name)!;
    validate(plan, next, movedApprovals(before, after, folder.name, phase => refsToPhase(plans.state(folder), phase, nodes, plans.state)));
    const effect = impact(plan, next);
    for (const row of effect.affected) {
      if (!row.after.retired || row.before?.retired) continue;
      const incoming = refsToPhase(plans.state(folder), row.phase, nodes, plans.state);
      if (row.after.retired.replacedBy?.includes("#")) incoming.push(...wholeSpecRefs(folder.name, nodes, plans.state));
      const conflict = incoming.find(line => line.includes("CLAUDE.md") || (!line.startsWith("Phase ") && !before.has(line.split(" ")[0]!)));
      if (conflict) throw Error("Unresolved reference outside revision: " + conflict);
      effect.summary.push(folder.name + "#" + row.phase + " retired: " + row.after.retired.reason);
    }
    return effect;
  });
  const view = recordViewOf(plans.record);
  const fileGraph = projectWaits(nodes, plans.state);
  const initial = view ? boardWaits(view, fileGraph) : fileGraph;
  for (const [name, plan] of before) initial.set(name, plan.phases);
  const waitProblems = changedWaits(initial, new Map([...after].map(([name, plan]) => [name, plan.phases])));
  if (waitProblems.length) throw Error(waitProblems.join("; "));
  const affected = effects.flatMap(e => e.affected);
  const { rows, warnings } = readAssignments(gitAt(root, deps.runner), "origin");
  const assignments = rows.filter(r => before.has(r.spec));
  if (assignments.some(r => affected.some(a => a.spec === r.spec && a.phase.toLowerCase() === r.phase.toLowerCase()))) throw Error("Cannot change assigned work");
  const sources = inputs.map(({ plan, folder, ...fields }) => ({ name: folder.name, ...fields }));
  const questions = Object.fromEntries([...after].map(([name, next]) => [name, next.questions ?? []]));
  const summary = effects.flatMap(e => e.summary);
  const preferredOrder = after.get(spec)?.spec.preferredOrder;
  if (order) summary.push("Preferred order " + (preferredOrder?.map(group => group.join(" = ")).join(" then ") || "cleared"));
  if (!summary.length) throw Error("No plan changes requested");
  const publication = inputs.some(i => i.source === "files") || affected.some(a => !a.before) ? checkout(gitAt(root, deps.runner)) : undefined;
  const files = publication ? publicationFiles(root, { inputs, after }) : [];
  const outputs = files.map(f => ({ path: f.path, hash: blobVersion(f.text ?? "") }));
  const preview = { spec, draft, sources, assignments, warnings, pending: plans.pending, summary, affected, questions, preferredOrder, publication, outputs };
  return { preview, before, after, inputs, files };
}

export interface Revision {
  inputs: ReturnType<typeof readInput>[];
  after: Map<string, JoinedPlan>;
  preview: { pending: number; warnings: string[] };
}
