import { realpathSync } from "node:fs";
import { readCards } from "../cards/read";
import { recordViewOf } from "../record/read";
import { parsePhaseSet } from "../commands/phase/args";
import { gitAt, gitCommonDir } from "../core/git";
import { parseJson } from "../core/json";
import { resolveSpec } from "../core/spec-folders";
import { loadNodes } from "../graph/nodes";
import { parseRef } from "../graph/relations";
import { findPhase } from "../phases/find-phase";
import { readLocalPlans, sourceProblem, type PlanReadDeps } from "../plan/read-plans";
import { RECORD_LAYOUT } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import type { LeaseOverlap } from "../workspaces/coordination";
import type { WorkerReservation } from "./worker-ownership";

type Target = WorkerReservation["target"];

export function allowsEdit(scope: string, repository: string, target: Target, cwd?: string) {
  const tuple = parseJson(scope.slice(5));
  if (!Array.isArray(tuple) || tuple.length !== 5 || JSON.stringify(tuple) !== scope.slice(5)) return false;
  const [common, root, spec, phase, allowed] = tuple;
  return common === repository && typeof root === "string" && realpathSync.native(root) === root
    && (!cwd || (cwd !== root && realpathSync.native(cwd) === cwd))
    && typeof spec === "string" && !!spec && typeof phase === "string" && !!phase && target.spec !== spec
    && Array.isArray(allowed) && allowed.includes(target.spec + "#" + target.id);
}

function targetOf(args: readonly string[], plans: ReturnType<typeof readLocalPlans>) {
  const [verb, action, spec, phase] = args;
  if (verb === "phase" && action === "set") {
    const edit = parsePhaseSet(args.slice(2));
    if (typeof edit !== "string") return edit;
  }
  if (verb === "spec-status" && action && spec && args.length === 3) return { specName: action };
  if (verb === "card" && action === "close" && args.length === 4) {
    const board = recordViewOf(plans.record);
    const covers = board && readCards(board).find(c => c.id === spec)?.coveredBy;
    if (covers?.length === 1) return { specName: parseRef(covers[0]!).target };
  }
  if (spec && phase && !spec.startsWith("-") && !phase.startsWith("-")) {
    if (verb === "phase" && ((action === "tick" && (args.length === 5 || (args.length === 7 && args[5] === "--evidence"))) ||
      (action === "note" && (args[4] === "--file" || args[4] === "--clear")))) return { specName: spec, phase };
    if (verb === "claim" && args.length === 4 && (action === "release" || action === "take")) return { specName: spec, phase };
  }
}

export function editScope(cwd: string, args: readonly string[], deps: PlanReadDeps): LeaseOverlap | undefined {
  if (!["phase", "claim", "spec-status", "card"].includes(args[0] ?? "")) return;
  try {
    const common = gitCommonDir(gitAt(cwd, deps.runner));
    if (!common.ok || listOutbox(outboxDir(common.value)).length) return;
    const repository = realpathSync.native(common.value);
    const plans = readLocalPlans(cwd, deps, new Date());
    const edit = targetOf(args, plans);
    if (!edit) return;
    const folder = resolveSpec(cwd, edit.specName);
    if (typeof folder === "string") return;
    const plan = plans.joined(folder.name);
    if (!plan && !("fields" in edit)) return;
    if (plans.pending || sourceProblem(cwd, plans, folder.name) || (plan && plan.spec.layout !== RECORD_LAYOUT)) return;
    const state = plans.state(folder);
    const phase = edit.phase && findPhase(state, edit.phase);
    if (typeof phase === "string") return;
    const edges = phase ? [phase.edges] : state.phases.map(p => p.edges);
    const refs = [...edges, "fields" in edit ? edit.fields : {}].flatMap(e => [...e.needs ?? [], ...e.needsDeployed ?? [], ...e.sameFilesAs ?? []]);
    const allowed = independentPhases(cwd, plans, folder.name, refs);
    const scope = "edit:" + JSON.stringify([repository, realpathSync.native(cwd), folder.name, phase?.id ?? "*", allowed]);
    return { scope, permits(other) {
      const tuple = parseJson(other);
      if (!Array.isArray(tuple) || tuple.length !== 4 || JSON.stringify(tuple) !== other) return false;
      const [common, spec, id, tree] = tuple;
      return common === repository && typeof spec === "string" && typeof id === "string"
        && (tree === null || (typeof tree === "string" && !!tree))
        && allowsEdit(scope, repository, { kind: "execute", spec, id }, tree ?? undefined);
    } };
  } catch { return; }
}

function independentPhases(root: string, plans: ReturnType<typeof readLocalPlans>, spec: string, refs: string[]) {
  const nodes = loadNodes(root, { marks: plans.marks });
  const edited = nodes.get(spec);
  if (!edited) return [];
  const excluded = new Set([spec, ...refs.map(ref => parseRef(ref.replace(/^phase\s+/i, "")).target),
    ...edited.relations.filter(r => r.type === "needs").map(r => r.target)]);
  const allowed: string[] = [];
  for (const [name, node] of nodes) {
    if (excluded.has(name) || node.codeMapPaths.some(path => edited.codeMapPaths.includes(path))
      || node.relations.some(r => r.type === "needs" && r.target === spec) || sourceProblem(root, plans, name)) continue;
    const phases = plans.joined(name)?.phases ?? plans.state(node.spec).phases;
    for (const phase of phases) {
      const edges = "edges" in phase ? phase.edges : phase;
      const needs = [...edges.needs, ...edges.needsDeployed ?? [], ...edges.sameFilesAs ?? []];
      if (!needs.some(ref => parseRef(ref.replace(/^phase\s+/i, "")).target === spec)) allowed.push(name + "#" + phase.id);
    }
  }
  return allowed;
}
