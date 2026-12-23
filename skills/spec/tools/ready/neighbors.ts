import type { SpecNode } from "../graph/nodes";
import type { SpecSource } from "../plan/state-source";
import { specLayout } from "../pr/groups";
import type { Neighbors } from "./release-graph";

export function neighborsOf(nodes: ReadonlyMap<string, SpecNode>, stateOf: SpecSource): Neighbors {
  return name => {
    const node = nodes.get(name);
    if (!node) return;
    const state = stateOf(node.spec);
    return { state, layout: specLayout(state, node.specBranch) };
  };
}
