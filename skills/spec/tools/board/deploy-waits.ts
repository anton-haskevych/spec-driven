import { waitDetail } from "../core/wait-reasons";
import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { resolvedPhaseKeys } from "./phase-keys";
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
        for (const target of resolvedPhaseKeys([ref], state, nodes)) {
          if (target.done && !target.deployed && !target.unshipped)
            waits.push({ waiter, target: target.key, ...(detail && { detail }) });
        }
      }
    }
  }
  return waits;
}
