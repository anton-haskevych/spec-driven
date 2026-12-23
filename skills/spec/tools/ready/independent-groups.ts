import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { specBranchStartProblems } from "../plan/ops/spec-branch";
import type { JoinedPlan } from "../plan/state-source";
import { specLayout } from "../pr/groups";
import { releaseLoops, type Neighbors } from "./release-graph";

export interface ShipAloneSuggestion {
  group: string;
  targets: string[];
}

export function shipAloneSuggestions(state: SpecState, nodes: ReadonlyMap<string, SpecNode>, plan?: JoinedPlan, neighbors?: Neighbors): ShipAloneSuggestion[] {
  if (nodes.get(state.spec.name)?.specBranch) return [];
  const loopsWith = (groups: string[]) => releaseLoops(state, nodes, specLayout(state, { cutFrom: "", shipAlone: groups }), neighbors);
  const groupOf = (id: string) => state.phases.find(p => p.id === id)?.edges.pr;
  const chosen = new Map<string, string[]>();
  const considered = new Set<string>();
  // A phase can wait on several releases. Freeing one exposes the next, so look again after each choice.
  for (;;) {
    const waited = loopsWith([...chosen.keys()]).flatMap(loop => loop.producers);
    const group = waited.map(groupOf).find(name => name !== undefined && !considered.has(name));
    if (!group) return [...chosen].map(([name, targets]) => ({ group: name, targets }));
    considered.add(group);
    const next = [...chosen.keys(), group];
    if (plan && specBranchStartProblems(plan, { cutFrom: "", shipAlone: next }).length) continue;
    if (loopsWith(next).some(loop => loop.producers.some(id => groupOf(id) === group))) continue;
    chosen.set(group, [...new Set(waited.filter(id => groupOf(id) === group))]);
  }
}

// The order display, both previews and start validation all read this one answer.
export function proposedShipAlone(...args: Parameters<typeof shipAloneSuggestions>): string[] {
  return shipAloneSuggestions(...args).map(({ group }) => group);
}
