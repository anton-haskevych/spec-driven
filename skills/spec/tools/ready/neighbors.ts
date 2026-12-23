import type { SpecNode } from "../graph/nodes";
import type { Spec } from "../core/spec-folders";
import type { SpecState } from "../core/spec-state";
import { specLayout } from "../pr/groups";
import type { Neighbors } from "./release-graph";

export function neighborsOf<S extends Spec>(nodes: ReadonlyMap<string, SpecNode<S>>, stateOf: (spec: S) => SpecState | undefined): Neighbors {
  return name => {
    const node = nodes.get(name);
    if (!node) return;
    const state = stateOf(node.spec);
    return state && { state, layout: specLayout(state, node.specBranch) };
  };
}
