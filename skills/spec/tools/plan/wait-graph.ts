import type { RecordView } from "../record/view";
import { fileWaits, type WaitGraph } from "../ready/work-waits";
import type { AnySpec } from "../core/spec-docs";
import type { SpecNode } from "../graph/nodes";
import { readWritablePlan, type SpecSource } from "./state-source";
import { loadSpecStateFromFiles } from "../core/spec-state";

export function boardWaits(view: RecordView, files: WaitGraph = new Map()): WaitGraph {
  const graph = new Map(files);
  for (const path of view.paths()) {
    const name = /^specs\/([^/]+)\/spec\.json$/.exec(path)?.[1];
    if (name) graph.set(name, readWritablePlan(view, name)?.phases ?? []);
  }
  return graph;
}

export function projectWaits(nodes: ReadonlyMap<string, SpecNode<AnySpec>>, state: SpecSource = loadSpecStateFromFiles): WaitGraph {
  const graph: WaitGraph = new Map();
  for (const [name, { spec }] of nodes) graph.set(name, fileWaits(state(spec)));
  return graph;
}
