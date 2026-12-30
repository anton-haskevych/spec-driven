import { boardWaits, projectWaits } from "../wait-graph";
import { gitAt } from "../../core/git";
import { treeAheadLine } from "../../context/board-lines";
import { resolveSpec, type SpecFolder } from "../../core/spec-folders";
import { diskReader } from "../../core/spec-docs";
import { blobVersion, isPlainObject } from "../../record/document";
import { recordViewOf } from "../../record/read";
import { planJoin } from "../join";
import { HISTORY } from "./history";
import { parkOf } from "../../core/park";
import { planChanges, phaseShapes } from "../plan-diff";
import { sourceProblem, type PlanReadDeps, type PlanSource } from "../read-plans";
import type { JoinedPlan } from "../state-source";
import { readAssignments } from "./assignments";
import { loadNodes } from "../../graph/nodes";
import { checkout, destinationOf } from "../../publish/revision-checkout";
import { publicationFiles } from "./files";
import { decideRevision } from "./decision";
import { aboutOf } from "../../questions/question-doc";

function fromFiles(folder: SpecFolder, plans: PlanSource): JoinedPlan {
  const state = plans.state(folder);
  if (!state.hasProgress || state.phases.some(p => !p.entry)) throw Error("Incomplete file plan");
  const joined = planJoin({ spec: folder.name, base: { tree: "checkout", head: "", state },
    trees: [], onBase: () => true, joinedAt: "1970-01-01" });
  if ("refused" in joined) throw Error(joined.refused);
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
  return { plan, source: joined ? "board" : "files",
    files: Object.fromEntries(files.map(path => [path, blobVersion(read(path) ?? "")])) };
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

function readDraft(draft: unknown, applying: boolean, first: ReturnType<typeof readInput>) {
  if (!isPlainObject(draft) || !Array.isArray(draft.changes ?? []) || Object.keys(draft).some(k => !["changes", "planVersion", "preferredOrder"].includes(k)))
    throw Error("Expected changes and planVersion");
  if (!applying && draft.planVersion !== first.plan.spec.planVersion && (first.source === "board" || draft.planVersion !== undefined))
    throw Error("Plan version changed, read the current plan");
  return { changes: Array.isArray(draft.changes) ? draft.changes : [], order: draft.preferredOrder };
}


function report(before: JoinedPlan, after: JoinedPlan, affected: ReturnType<typeof decideRevision>["affected"]) {
  const summary = planChanges(phaseShapes(before), phaseShapes(after)).map(({ text }) => text);
  for (const row of affected.filter(row => row.spec === before.spec.name)) {
    if (row.after.retired && !row.before?.retired) summary.push(row.spec + "#" + row.phase + " retired: " + row.after.retired.reason);
    else if (!summary.length) summary.push("changed phase " + row.phase);
  }
  return summary;
}

export function prepareRevision(root: string, spec: string, draft: unknown, deps: PlanReadDeps, also: string[], plans: PlanSource, applying = false) {
  const inputs = [spec, ...also].map(name => readInput(root, plans, name));
  if (new Set([spec, ...also]).size !== inputs.length) throw Error("Duplicate revision scope");
  const request = readDraft(draft, applying, inputs[0]!);
  const before = new Map(inputs.map(i => [i.folder.name, i.plan]));
  const nodes = loadNodes(root, plans);
  const view = recordViewOf(plans.record);
  const filesGraph = projectWaits(nodes, plans.state);
  const graph = view ? boardWaits(view, filesGraph) : filesGraph;
  const { after, affected, dependencies } = decideRevision(before, spec, request, graph, nodes);
  const { rows, previous, warnings } = readAssignments(gitAt(root, deps.runner), applying ? "origin" : "hub");
  const assignments = rows.filter(r => before.has(r.spec));
  if (assignments.some(r => affected.some(a => a.spec === r.spec && a.phase.toLowerCase() === r.phase.toLowerCase()))) throw Error("Cannot change assigned work");
  const sources = inputs.map(({ plan, folder, source, files }) => {
    const name = folder.name;
    const phases = affected.filter(a => a.spec === name);
    const paths = phases.flatMap(a => [a.before?.file, a.after.file]);
    const guidance = Object.fromEntries(Object.entries(files).filter(([path]) => source === "files" || paths.includes(path) || path === "CLAUDE.md"));
    const relevant = (p: JoinedPlan) => p.questions?.filter(q => phases.some(a => a.phase === aboutOf(q.about)?.phase)) ?? [];
    const { release, owner, stale, dropped, layout } = plan.spec;
    const { pushes: _pushes, attributed: _authors, ...layoutRules } = plan.spec.specBranch ?? {};
    const specBranch = plan.spec.specBranch && layoutRules;
    const status = plan.spec.status === "draft" ? "active" : plan.spec.status;
    const next = after.get(name)!;
    const order = request.order !== undefined || phases.some(a => a.after.retired) ? [plan.spec.preferredOrder, next.spec.preferredOrder] : undefined;
    return { name, source, guidance, release, specBranch, owner, stale, status, dropped, layout, order, prior: relevant(plan), questions: relevant(next) };
  });
  const questions = Object.fromEntries([...after].map(([name, next]) => [name, next.questions ?? []]));
  const summary = inputs.flatMap(({ plan }) => report(plan, after.get(plan.spec.name)!, affected));
  const preferredOrder = after.get(spec)?.spec.preferredOrder;
  if (request.order) summary.push("Preferred order " + (preferredOrder?.map(group => group.join(" = ")).join(" then ") || "cleared"));
  const publication = inputs.some(i => i.source === "files") || affected.some(a => !a.before) ? checkout(gitAt(root, deps.runner)) : undefined;
  const files = publication ? publicationFiles(root, { inputs, after }) : [];
  const outputs = files.map(f => ({ path: f.path, hash: blobVersion(f.text ?? "") }));
  const base = view?.tip.kind === "at" ? view.tip.sha : undefined;
  const destination = publication ? publication.destination : destinationOf(gitAt(root, deps.runner));
  const preview = { spec, draft, destination, sources, dependencies, base, assignments, warnings, pending: plans.pending, summary, affected, questions, preferredOrder, publication, outputs };
  const claims = affected.map(({ spec, phase }) => previous.find(p => p.spec === spec && p.phase === phase) ?? { spec, phase });
  return { preview, before, after, inputs, files, claims, nodes };
}

export interface RevisionPlans {
  inputs: ReturnType<typeof readInput>[];
  after: Map<string, JoinedPlan>;
}
export type Revision = ReturnType<typeof prepareRevision>;
