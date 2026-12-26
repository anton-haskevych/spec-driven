import { join } from "node:path";
import { needsCycle } from "../core/phase-edges";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { resolvePhaseRef } from "../ready/refs";
import { error, warning, type Issue } from "./issue";
import type { SpecFolder } from "../core/spec-folders";

export function phaseEdgeIssues(state: SpecState<SpecFolder>, nodes: ReadonlyMap<string, SpecNode>, onlyPointer?: string): Issue[] {
  const phases = state.phases.filter((phase) => !onlyPointer || phase.pointer === onlyPointer);
  return [...phases.flatMap((phase) => unresolved(state, nodes, phase)), ...cycles(state, onlyPointer), ...phases.flatMap((phase) => openAfterDeploy(state, phase))];
}

// The deployment is history and stays. The open work never went out with it, so nothing that waits on the phase may start.
function openAfterDeploy(state: SpecState<SpecFolder>, phase: PhaseState): Issue[] {
  if (!phase.openAfterDeploy) return [];
  const next = `phase add ${state.spec.name} "<title>" --work <kind> --after ${phase.id}, then phase move ${state.spec.name} <task> --to <new phase> --from ${phase.id}`;
  return [warning(join(state.spec.dir, phase.pointer), `phase ${phase.id} is marked deployed${phase.deployedOn ? ` (${phase.deployedOn})` : ""} but has open tasks, so what waits on it is held. Move them to a follow-up: ${next}`)];
}

function unresolved(state: SpecState<SpecFolder>, nodes: ReadonlyMap<string, SpecNode>, phase: PhaseState): Issue[] {
  const file = join(state.spec.dir, phase.pointer);
  const refs = [
    ...phase.edges.needs.map((ref) => ["needs", ref]),
    ...phase.edges.needsMerged.map((ref) => ["needs-merged", ref]),
    ...phase.edges.needsDeployed.map((ref) => ["needs-deployed", ref]),
    ...phase.edges.sameFilesAs.map((ref) => ["same-files-as", ref]),
  ];
  return refs.flatMap(([field, ref]) => {
    const resolution = resolvePhaseRef(ref ?? "", state, nodes);
    return resolution.kind === "unknown" ? [error(file, `${field} ${ref}: ${resolution.reason}`)] : [];
  });
}

function cycles(state: SpecState<SpecFolder>, onlyPointer?: string): Issue[] {
  const byId = new Map(state.phases.map((phase) => [phase.id, phase.edges.needs]));
  return state.phases.flatMap((phase) => {
    if (onlyPointer && phase.pointer !== onlyPointer) return [];
    const loop = needsCycle((id) => byId.get(id), phase.id);
    return loop ? [error(join(state.spec.dir, phase.pointer), `needs cycle: ${loop.join(" → ")}`)] : [];
  });
}
