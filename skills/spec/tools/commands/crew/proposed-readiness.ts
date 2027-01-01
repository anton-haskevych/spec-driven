import type { BoardInputs } from "../../board/inputs";
import type { ObservedPlans } from "./observe-plans";
import { joinedActivity } from "../../board/joined-activity";
import { docsOf, type AnySpec } from "../../core/spec-docs";
import { markRequiredChecks, type SpecNode } from "../../graph/nodes";
import { loadSpecsAround } from "../../mainline/load-specs";
import { joinedPhaseMarks, joinedSpecState, type JoinedPlan } from "../../plan/state-source";
import { specLayout } from "../../pr/groups";
import { deliveryFinding } from "../../ready/delivery";
import { proposedShipAlone } from "../../ready/independent-groups";
import { neighborsOf } from "../../ready/neighbors";
import { inCrews } from "./open-crews";
import { previewCrew } from "./preview-crew";
import type { SpecState } from "../../core/spec-state";

type Changes = ReadonlyMap<string, JoinedPlan>;

function projectedStates(nodes: Map<string, SpecNode<AnySpec>>, after: Changes, observed?: BoardInputs) {
  const states = new Map<string, SpecState<AnySpec>>();
  for (const [name, plan] of after) {
    const node = nodes.get(name);
    if (!node) throw Error("missing plan for " + name);
    nodes.set(name, { ...node, phases: joinedPhaseMarks(plan), specBranch: plan.spec.specBranch });
    const docs = docsOf(node.spec);
    const reviewed = observed?.states.get(name)?.reviewed ?? docs.has("reviews");
    states.set(name, { ...joinedSpecState(node.spec, docs.read, plan), reviewed });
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
  const activity = joinedActivity([...after.values()], inputs.workspaces, name => inputs.plans.specPrs(name, inputs.prDocs.get(name)), inputs.base.branch);
  for (const [key, value] of inputs.joinedActivity) {
    if (!after.has(key.split("#")[0]!)) activity.set(key, value);
  }
  const workspaces = inputs.workspaces.map(w => ({
    ...w, branchOnly: new Map([...w.branchOnly].filter(([name]) => !after.has(name))),
  }));
  return { ...inputs, states, nodes, stages, workspaces, joinedActivity: activity, plans: { ...inputs.plans, joined, published: inputs.plans.published ?? inputs.plans } };
}

export async function planReadiness(root: string, spec: string, { plans, board: read, runner }: ObservedPlans, after: Changes = new Map(), around?: ReadonlyMap<string, SpecNode<AnySpec>>) {
  const findings: string[] = [];
  try {
    const nodes = new Map<string, SpecNode<AnySpec>>(around ?? loadSpecsAround(root, [spec, ...after.keys()], plans, runner).nodes);
    const states = projectedStates(nodes, after, read.ok ? read.value.inputs : undefined);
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
    if (!read.ok) return ["Crew conditional · " + read.reason, ...findings].join(" · ");
    const { inputs, crew } = read.value;
    const board = after.size ? proposedBoard(inputs, nodes, states, after) : inputs;
    const picks = await inCrews(root, crew, async (crews) => {
      const lines = [];
      for (const name of after.size ? after.keys() : [spec])
        lines.push((after.size > 1 ? name + " · " : "") + await previewCrew(root, name, crews, crew, { board, proposed: after }));
      return lines;
    });
    return [...picks, ...findings].join(" · ");
  } catch (error) { return ["Crew conditional · " + String(error), ...findings].join(" · "); }
}
