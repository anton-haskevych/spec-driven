import { isDeepStrictEqual } from "node:util";
import { gitAt } from "../../core/git";
import { resolveSpec, type SpecFolder } from "../../core/spec-folders";
import { diskReader } from "../../core/spec-state";
import { blobVersion, isPlainObject } from "../../record/document";
import { recordViewOf } from "../../record/read";
import { readPhaseDoc } from "../docs/phase-doc";
import { shipAloneMoves } from "../docs/spec-branch-rules";
import { specPlanProblems } from "../docs/spec-plan";
import { planJoin } from "../join";
import { planChanges, planShapeOf } from "../plan-diff";
import { readPlansAt, type PlanReadDeps, type PlanSource } from "../read-plans";
import type { JoinedPlan } from "../state-source";
import { readAssignments } from "./assignments";
import { revise } from "./transfer";
import { loadNodes } from "../../graph/nodes";
import { refsToPhase } from "../../phases/review-refs";
import { sourceProblem } from "./view";

function fromFiles(folder: SpecFolder, plans: PlanSource): JoinedPlan {
  const state = plans.state(folder);
  if (!state.hasProgress || state.phases.some(p => !p.entry)) throw Error("Incomplete file plan");
  const joined = planJoin({ spec: folder.name, base: { tree: "checkout", head: "", state },
    trees: [], onBase: () => true, joinedAt: "1970-01-01" });
  if ("refused" in joined) throw Error(joined.refused);
  return { spec: joined.spec, phases: joined.phases };
}

function snapshot(folder: SpecFolder, plans: PlanSource) {
  const joined = plans.joined(folder.name);
  const plan = joined ?? fromFiles(folder, plans);
  const read = diskReader(folder.dir);
  const files = ["progress.md", "CLAUDE.md", ...plan.phases.map(p => p.file)];
  const view = recordViewOf(plans.record);
  const versions = view?.paths().filter(p => p.startsWith("specs/" + folder.name + "/")).map(p => [p, view.version(p)]) ?? [];
  return { plan, source: joined ? "board" : "files", versions: Object.fromEntries(versions),
    files: Object.fromEntries(files.map(path => [path, blobVersion(read(path) ?? "")])) };
}

function validate(before: JoinedPlan, after: JoinedPlan) {
  const problems = [...specPlanProblems(after.spec, after.phases), ...shipAloneMoves(before.spec, before.phases, after.phases)];
  for (const phase of after.phases) problems.push(...readPhaseDoc(phase).problems);
  if (problems.length) throw Error(problems.join("; "));
}

function impact(before: JoinedPlan, after: JoinedPlan) {
  const affected = after.phases.flatMap(phase => {
    const prior = before.phases.find(p => p.id === phase.id);
    return isDeepStrictEqual(prior, phase) ? [] : [{ spec: before.spec.name, phase: phase.id, before: prior, after: phase }];
  });
  const summary = planChanges(planShapeOf(before), planShapeOf(after));
  return { affected, summary: summary.length ? summary : affected.map(row => "changed phase " + row.phase) };
}

function readInput(root: string, plans: PlanSource, spec: string) {
  const folder = resolveSpec(root, spec);
  if (typeof folder === "string") throw Error(folder);
  const problem = sourceProblem(root, plans, spec);
  if (problem) throw Error(problem);
  return { ...snapshot(folder, plans), folder };
}

export function previewRevision(root: string, spec: string, draft: unknown, deps: PlanReadDeps, also: string[] = []) {
  if (!isPlainObject(draft) || !Array.isArray(draft.changes) || Object.keys(draft).some(k => !["changes", "planVersion"].includes(k)))
    throw Error("Expected changes and planVersion");
  const plans = readPlansAt(root, deps, new Date());
  const inputs = [spec, ...also].map(name => readInput(root, plans, name));
  const first = inputs[0]!;
  if (draft.planVersion !== first.plan.spec.planVersion && (first.source === "board" || draft.planVersion !== undefined))
    throw Error("Plan version changed, read the current plan");
  const before = new Map(inputs.map(i => [i.folder.name, i.plan]));
  const after = revise(before, spec, draft.changes);
  const nodes = loadNodes(root, plans);
  const effects = inputs.map(({ plan, folder }) => {
    const next = after.get(folder.name)!;
    validate(plan, next);
    const effect = impact(plan, next);
    for (const row of effect.affected) {
      if (!row.after.retired || row.before?.retired) continue;
      const incoming = refsToPhase(plans.state(folder), row.phase, nodes, plans.state);
      const conflict = incoming.find(line => line.includes("CLAUDE.md") || (!line.startsWith("Phase ") && !before.has(line.split(" ")[0]!)));
      if (conflict) throw Error("Unresolved reference outside revision: " + conflict);
      effect.summary.push(folder.name + "#" + row.phase + " retired: " + row.after.retired.reason);
    }
    return effect;
  });
  const affected = effects.flatMap(e => e.affected);
  const { rows, warnings } = readAssignments(gitAt(root, deps.runner));
  const assignments = rows.filter(r => before.has(r.spec));
  if (assignments.some(r => affected.some(a => a.spec === r.spec && a.phase === r.phase))) throw Error("Cannot change assigned work");
  const sources = inputs.map(({ plan, folder, ...fields }) => ({ name: folder.name, ...fields }));
  const questions = Object.fromEntries([...after].map(([name, next]) => [name, next.questions ?? []]));
  return { spec, draft, sources, assignments, warnings, pending: plans.pending, summary: effects.flatMap(e => e.summary), affected, questions };
}
