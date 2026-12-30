import { markRequiredChecks, type SpecNode } from "../graph/nodes";
import { recordSpecNames } from "../plan/kinds";
import { specBranchStartProblems } from "../plan/ops/spec-branch";
import { joinedPhaseMarks, joinedSpecState, readWritablePlan, type JoinedPlan } from "../plan/state-source";
import { specLayout } from "../pr/groups";
import type { RecordView } from "../record/view";
import { proposedShipAlone } from "./independent-groups";
import { describeLoop, releaseLoops, type Neighbors } from "./release-graph";

export interface BoardGraph {
  nodes: ReadonlyMap<string, SpecNode>;
  neighbors: Neighbors;
}

const stateOf = (plan: JoinedPlan) => joinedSpecState({ name: plan.spec.name, dir: "" }, () => undefined, plan);

// Whole-spec waits need every consumer to determine which checks are required.
export function boardGraph(view: RecordView, names: readonly string[] = recordSpecNames(view.paths())): BoardGraph {
  const plans = new Map(names.flatMap((name) => {
    const plan = readWritablePlan(view, name);
    return plan ? [[name, plan] as const] : [];
  }));
  const nodes = new Map([...plans].map(([name, plan]) => [name, nodeOf(plan)]));
  markRequiredChecks(nodes);
  return { nodes, neighbors: (name) => {
    const plan = plans.get(name);
    return plan && { state: stateOf(plan), layout: specLayout(stateOf(plan), plan.spec.specBranch) };
  } };
}

// The ship-alone choice is fixed at the start. A loop it causes is refused only when another choice avoids it; one
// that no choice avoids starts, and each tick shows it, so unrelated work goes on.
export function avoidableLoop(plan: JoinedPlan, shipAlone: readonly string[], { nodes, neighbors }: BoardGraph): string | undefined {
  const state = stateOf(plan);
  const known = new Map(nodes).set(plan.spec.name, nodeOf(plan));
  markRequiredChecks(known);
  const loops = (groups: readonly string[]) => releaseLoops(state, known, specLayout(state, { cutFrom: "", shipAlone: [...groups] }), neighbors);
  const [first, ...rest] = loops(shipAlone);
  if (!first) return undefined;
  const proposed = proposedShipAlone(state, known, plan, neighbors);
  const better = [[...new Set([...shipAlone, ...proposed])], proposed].find((groups) => groups.length > 0
    && specBranchStartProblems(plan, { cutFrom: "", shipAlone: groups }).length === 0 && loops(groups).length <= rest.length);
  return better && `${describeLoop(first)} Start with --ship-alone ${better.join(",")} instead`;
}

function nodeOf(plan: JoinedPlan): SpecNode {
  const { name, status, specBranch, owner, stale } = plan.spec;
  return { spec: { name, dir: "" }, phases: joinedPhaseMarks(plan), codeMapPaths: [], relations: [], meta: { area: [], domain: [], scope: [], ...(owner && { owner }), ...(stale && { stale }) },
    ...(status && { status }), ...(specBranch && { specBranch }) };
}
