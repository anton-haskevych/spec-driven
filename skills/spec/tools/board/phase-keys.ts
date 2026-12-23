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
    return resolution.phases.map(({ label, ...facts }) => ({ key: phaseKey(state.spec.name, label, nodes), ...facts }));
  });
}

export function rowKey(row: { spec: string; phase?: string }): string {
  return row.phase === undefined ? row.spec : `${row.spec}#${row.phase}`;
}

export function splitKey(key: string): { spec: string; phase?: string } {
  const at = key.indexOf("#");
  return at < 0 ? { spec: key } : { spec: key.slice(0, at), phase: key.slice(at + 1) };
}

function phaseKey(spec: string, label: string, nodes: ReadonlyMap<string, SpecNode>): string {
  return label.includes("#") || nodes.has(label) ? label : `${spec}#${label}`;
}
