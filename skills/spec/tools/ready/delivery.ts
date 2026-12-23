import { approvalOf } from "../questions/gate";
import { isGateItem } from "../core/gate";
import type { JoinedPlan } from "../plan/state-source";
import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import type { SpecLayout } from "../pr/groups";
import { describeLoop, releaseGraph, releaseLoops, type Neighbors } from "./release-graph";

export function deliveryFinding(state: SpecState, nodes: ReadonlyMap<string, SpecNode>, layout: SpecLayout, plan?: JoinedPlan, neighbors?: Neighbors) {
  const [loop] = releaseLoops(state, nodes, layout, neighbors);
  if (loop) return describeLoop(loop);
  const { waits, errors } = releaseGraph(state, nodes, layout, neighbors);
  if (errors.length || waits.length) return errors[0] ?? waits[0];
  for (const phase of plan?.phases ?? []) {
    if (phase.retired || !plan) continue;
    const gate = phase.tasks.find(t => !t.done && (t.gate || isGateItem(t.text)) && !approvalOf(plan, phase.id, t.id));
    if (gate) return phase.id + " · approval pending for " + gate.id + ". Check the gate before proceeding.";
  }
}
