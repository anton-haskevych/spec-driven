import type { BoardInputs } from "../../board/inputs";
import { loadBoardInputs } from "../../board/load";
import { joinedActivity } from "../../board/joined-activity";
import { docsOf, type AnySpec } from "../../core/spec-docs";
import { executionDeps } from "./runtime";
import { loadNodes, markRequiredChecks, type SpecNode } from "../../graph/nodes";
import { readPlansAt, type PlanSource } from "../../plan/read-plans";
import { joinedPhaseMarks, joinedSpecState, type JoinedPlan } from "../../plan/state-source";
import { specLayout } from "../../pr/groups";
import { deliveryFinding } from "../../ready/delivery";
import { proposedShipAlone } from "../../ready/independent-groups";
import { neighborsOf } from "../../ready/neighbors";
import { ownSessionId } from "../../sessions/own";
import type { JoinDeps } from "../join";
import { inCrews } from "./open-crews";
import { previewCrew } from "./preview-crew";
import type { SpecState } from "../../core/spec-state";

type Changes = ReadonlyMap<string, JoinedPlan>;

function projectedStates(nodes: Map<string, SpecNode<AnySpec>>, after: Changes) {
  const states = new Map<string, SpecState<AnySpec>>();
  for (const [name, plan] of after) {
    const node = nodes.get(name);
    if (!node) throw Error("missing plan for " + name);
    nodes.set(name, { ...node, phases: joinedPhaseMarks(plan), specBranch: plan.spec.specBranch });
    states.set(name, joinedSpecState(node.spec, docsOf(node.spec).read, plan));
  }
  if (after.size) markRequiredChecks(nodes);
  return states;
}

function proposedBoard(inputs: BoardInputs, local: Map<string, SpecNode>, proposed: ReturnType<typeof projectedStates>, after: Changes): BoardInputs {
  const nodes = new Map(inputs.nodes);
  for (const name of after.keys()) nodes.set(name, local.get(name)!);
  markRequiredChecks(nodes);
  const states = new Map([...inputs.states, ...proposed]);
  const stages = new Map(inputs.stages);
  for (const name of after.keys()) stages.delete(name);
  const joined = (name: string) => after.get(name) ?? inputs.plans.joined(name);
  const activity = joinedActivity([...after.values()], inputs.workspaces, name => inputs.prDocs.get(name), inputs.base.branch);
  for (const [key, value] of inputs.joinedActivity) {
    if (!after.has(key.split("#")[0]!)) activity.set(key, value);
  }
  const workspaces = inputs.workspaces.map(w => ({
    ...w, branchOnly: new Map([...w.branchOnly].filter(([name]) => !after.has(name))),
  }));
  return { ...inputs, states, nodes, stages, workspaces, joinedActivity: activity, plans: { ...inputs.plans, joined, published: inputs.plans.published ?? inputs.plans } };
}

export async function planReadiness(root: string, spec: string, deps: JoinDeps, source?: PlanSource, after: Changes = new Map(), around?: ReadonlyMap<string, SpecNode<AnySpec>>) {
  const findings: string[] = [];
  try {
    const plans = source ?? readPlansAt(root, deps, deps.now());
    const nodes = new Map<string, SpecNode<AnySpec>>(around ?? loadNodes(root, plans));
    const states = projectedStates(nodes, after);
    const stateOf = (one: AnySpec): SpecState => states.get(one.name) ?? plans.state(one);
    const neighbors = neighborsOf(nodes, stateOf);
    for (const name of after.size ? after.keys() : [spec]) {
      const node = nodes.get(name);
      if (!node) continue;
      const state = stateOf(node.spec);
      const plan = after.get(name) ?? plans.joined(name);
      const layout = specLayout(state, node.specBranch ?? { cutFrom: "", shipAlone: proposedShipAlone(state, nodes, plan, neighbors) });
      const issue = deliveryFinding(state, nodes, layout, plan, neighbors);
      if (issue) findings.push((after.size > 1 ? name + " · " : "") + issue);
    }
    const crew = { ...executionDeps(), runner: deps.runner, asyncRunner: deps.asyncRunner, now: deps.now, env: deps.env ?? {} };
    const own = ownSessionId(crew.env);
    if (!own) return ["Crew conditional · session unavailable", ...findings].join(" · ");
    const read = await loadBoardInputs(root, { local: false, ownSessionId: own }, crew, deps.now());
    if (!read.ok) return ["Crew conditional · " + read.reason, ...findings].join(" · ");
    const board = after.size ? proposedBoard(read.value, nodes, states, after) : read.value;
    const picks = await inCrews(root, { deps: crew }, async (crews) => {
      const lines = [];
      for (const name of after.size ? after.keys() : [spec])
        lines.push((after.size > 1 ? name + " · " : "") + await previewCrew(root, name, crews, crew, { board, proposed: after }));
      return lines;
    });
    return [...picks, ...findings].join(" · ");
  } catch (error) { return ["Crew conditional · " + String(error), ...findings].join(" · "); }
}
