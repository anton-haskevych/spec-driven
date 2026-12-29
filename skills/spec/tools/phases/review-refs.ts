import type { WaitGraph } from "../ready/work-waits";
import { fileWaits } from "../ready/work-waits";
import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { parseRef, phasesInRef } from "../core/phase-ref";
import type { Spec } from "../core/spec-folders";

const EDGE_FIELDS = [
  ["needs", "needs"],
  ["needs-merged", "needsMerged"],
  ["needs-deployed", "needsDeployed"],
  ["same-files-as", "sameFilesAs"],
] as const;

export interface Incoming {
  owner: string;
  phase?: string;
  location: "guide" | "phase";
  kind: string;
  target: string;
  ref: string;
  reason?: string;
}

export function describeRef({ owner, phase, location, kind, target, ref }: Incoming) {
  const prefix = owner === target ? "" : owner + " ";
  return prefix + (location === "guide" ? "CLAUDE.md" : "Phase " + phase) + " " + kind + " " + ref;
}

export function incomingRefs(target: string, id: string | undefined, graph: WaitGraph, nodes: ReadonlyMap<string, SpecNode>): Incoming[] {
  const refs: Incoming[] = [];
  const covers = (range?: string) => id === undefined ? range === undefined : !!range && phasesInRef(range, [id]).length > 0;
  for (const [owner, phases] of graph) {
    if (owner !== target) for (const relation of nodes.get(owner)?.relations ?? []) {
      if (relation.target !== target || !covers(relation.phases) || (!id && relation.type !== "needs")) continue;
      refs.push({ owner, location: "guide", kind: relation.type, target, ref: target + (relation.phases ? "#" + relation.phases : "") });
    }
    for (const phase of phases) {
      if (phase.retired || (owner === target && phase.id === id)) continue;
      for (const [kind, key] of EDGE_FIELDS) for (const ref of phase[key] ?? []) {
        const parsed = ref.includes("#") || graph.has(ref) ? parseRef(ref) : { target: owner, phases: ref.replace(/^phase\\s+/i, "") };
        if (parsed.target === target && covers(parsed.phases)) refs.push({
          owner, phase: phase.id, location: "phase", kind, target, ref, reason: phase.why?.[ref],
        });
      }
    }
  }
  return refs;
}

export function refsToPhase<S extends Spec>(state: SpecState, phaseId: string | undefined, nodes: ReadonlyMap<string, SpecNode<S>>, states: (spec: S) => SpecState): string[] {
  const graph: WaitGraph = new Map([[state.spec.name, fileWaits(state)]]);
  for (const [owner, node] of nodes) if (owner !== state.spec.name) graph.set(owner, fileWaits(states(node.spec)));
  return incomingRefs(state.spec.name, phaseId, graph, nodes).map(describeRef);
}
