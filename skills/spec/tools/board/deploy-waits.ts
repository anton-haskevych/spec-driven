import { waitDetail } from "../core/wait-reasons";
import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { resolvePhaseRef } from "../ready/refs";
import { rowKey } from "../core/row-key";

export interface DeployWait {
  waiter: string;
  target: string;
  detail?: string;
}

export function deployWaits(states: readonly SpecState[], nodes: ReadonlyMap<string, SpecNode>): DeployWait[] {
  const waits: DeployWait[] = [];
  for (const state of states) {
    for (const phase of state.phases) {
      if (phase.done) continue;
      const waiter = rowKey({ spec: state.spec.name, phase: phase.id });
      for (const ref of phase.edges.needsDeployed) {
        const detail = waitDetail(phase, ref);
        const resolved = resolvePhaseRef(ref, state, nodes, "deployed");
        if (resolved.kind === "unknown") continue;
        for (const target of resolved.phases) {
          if (target.id && target.done && !target.met && !target.unshipped)
            waits.push({ waiter, target: rowKey({ spec: target.spec, phase: target.id }), ...(detail && { detail }) });
        }
      }
    }
  }
  return waits;
}
