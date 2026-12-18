import { approvalOf } from "../questions/gate";
import { isGateItem } from "../core/gate";
import type { JoinedPlan } from "../plan/state-source";
import { needsCycle } from "../core/phase-edges";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import type { SpecLayout } from "../pr/groups";
import { DEFAULT_PR_GROUP } from "../plan/docs/pr-doc";
import { needsOf, sameFileBlockers } from "./ready-set";
import { resolvePhaseRef } from "./refs";

type Nodes = ReadonlyMap<string, SpecNode>;

function releaseOf(layout: SpecLayout, target: PhaseState) {
  if (layout.finalPr?.phases.includes(target)) return { name: "final PR", phases: layout.finalPr.phases };
  const group = layout.groups.get(target.edges.pr ?? DEFAULT_PR_GROUP);
  return group && { name: "PR " + (target.edges.pr ?? DEFAULT_PR_GROUP), phases: group.phases };
}

export function deliveryDependencies(state: SpecState, nodes: Nodes, layout: SpecLayout) {
  const edges = new Map<string, string[]>();
  const waits: string[] = [];
  const errors: string[] = [];
  const prefix = state.spec.name + "#";
  function add(phase: PhaseState, refs: string[], deployment: boolean, next: string[]) {
    for (const ref of refs) {
      const resolved = resolvePhaseRef(ref, state, nodes);
      if (resolved.kind === "unknown") {
        errors.push(phase.id + " → " + ref + " · " + resolved.reason + ". Check the prerequisite.");
        continue;
      }
      for (const mark of resolved.phases) {
        if (mark.done && (!deployment || mark.deployed)) continue;
        const id = mark.label.startsWith(prefix) ? mark.label.slice(prefix.length) : mark.label;
        const producer = state.phases.find(p => p.id === id);
        if (!producer) {
          waits.push(phase.id + " → " + id + " · confirm external " + (deployment ? "deployment" : "completion") + " with its owner");
        } else if (deployment) {
          const step = "deploy " + id;
          next.push(step);
          const release = releaseOf(layout, producer);
          edges.set(step, release ? [release.name] : producer.done ? [] : [id]);
          if (release) edges.set(release.name, release.phases.filter(p => !p.done).map(p => p.id));
          waits.push(phase.id + " · confirm deployment of " + id + " before starting");
        } else next.push(id);
      }
    }
  }
  state.phases.forEach((phase, index) => {
    if (phase.done) return;
    const next = sameFileBlockers(state, phase, index);
    edges.set(phase.id, next);
    if (phase.pendingPush) waits.push(phase.id + " · confirm publication of pending work");
    else if (!phase.code) waits.push(phase.id + " · assign this task to a person. The crew skips task phases.");
    add(phase, needsOf(state, phase), false, next);
    add(phase, phase.edges.needsDeployed, true, next);
  });
  return { edges, waits, errors };
}

export function deliveryFinding(state: SpecState, nodes: Nodes, layout: SpecLayout, plan?: JoinedPlan) {
  const { edges, waits, errors } = deliveryDependencies(state, nodes, layout);
  for (const phase of state.phases) {
    if (phase.done) continue;
    const cycle = needsCycle(id => edges.get(id), phase.id);
    if (!cycle) continue;
    const remedy = cycle.some(step => step.startsWith("deploy "))
      ? "Separate the prerequisite release from its consumer."
      : "Check the prerequisite and shared-file order before changing either.";
    return "Dead end · " + cycle.join(" → ") + ". " + remedy;
  }
  if (errors.length || waits.length) return errors[0] ?? waits[0];
  for (const phase of plan?.phases ?? []) {
    if (phase.retired || !plan) continue;
    const gate = phase.tasks.find(t => !t.done && (t.gate || isGateItem(t.text)) && !approvalOf(plan, phase.id, t.id));
    if (gate) return phase.id + " · approval pending for " + gate.id + ". Check the gate before proceeding.";
  }
}
