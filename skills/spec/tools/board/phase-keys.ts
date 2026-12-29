import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { resolvePhaseRef } from "../ready/refs";

export interface KeyedPhase {
  key: string;
  done: boolean;
  deployed: boolean;
  merged: boolean;
  unshipped?: boolean;
}

export function resolvedPhaseKeys(refs: readonly string[], state: SpecState, nodes: ReadonlyMap<string, SpecNode>): KeyedPhase[] {
  return refs.flatMap((ref) => {
    const resolution = resolvePhaseRef(ref, state, nodes);
    if (resolution.kind !== "ok") return [];
    return resolution.phases.map(({ spec, id, done, deployed, merged, unshipped }) => ({
      key: id ? `${spec}#${id}` : spec, done, deployed, merged, ...(unshipped && { unshipped }),
    }));
  });
}
