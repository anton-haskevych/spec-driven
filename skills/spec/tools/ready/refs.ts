import { acceptsDeployment, holdsSpecOpen } from "../core/spec-completion";
import { needsOf } from "../core/phase-needs";
import { prerequisites, type WaitsUntil } from "../core/phase-edges";
import type { PhaseState, SpecState } from "../core/spec-state";
import { hasFinishedStatus, type PhaseMark, type SpecNode } from "../graph/nodes";
import { normalizedRef, parseRef, phasesInRef } from "../core/phase-ref";

export function requirements(state: SpecState, phase: PhaseState, nodes: ReadonlyMap<string, SpecNode>) {
  return prerequisites(phase.edges, needsOf(state, phase)).map(({ ref, until }) =>
    ({ ref, until, resolution: resolvePhaseRef(ref, state, nodes, until) }));
}

interface Target {
  spec: string;
  id?: string;
  code?: boolean;
  label: string;
  until: WaitsUntil;
  met: boolean;
  done: boolean;
  deployed: boolean;
  merged: boolean;
  unshipped?: boolean;
}

type Resolution = { kind: "ok"; phases: Target[] } | { kind: "unknown"; reason: string };
type Facts = Pick<PhaseMark, "id" | "done" | "code" | "deployed" | "merged" | "unshipped" | "openAfterDeploy">;

function credited(spec: string, phase: Facts, until: WaitsUntil, label: string): Target {
  const done = phase.done && !phase.openAfterDeploy;
  const merged = done && (phase.code === false || !!phase.merged);
  const deployed = done && phase.deployed;
  const met = { completed: done, merged, deployed }[until];
  return { spec, id: phase.id, code: phase.code !== false, label, until, met, done, deployed, merged, ...(phase.unshipped && { unshipped: true }) };
}

export function resolvePhaseRef(rawRef: string, state: SpecState, nodes: ReadonlyMap<string, SpecNode>, until: WaitsUntil = "completed"): Resolution {
  const ref = normalizedRef(rawRef);
  if (!ref.includes("#") && !nodes.has(ref)) return resolveLocal(ref, state, until);
  const { target, phases } = parseRef(ref);
  const node = nodes.get(target);
  if (!node) return { kind: "unknown", reason: `no spec named ${target}` };
  if (!phases && until === "completed" && (node.phases.length === 0 || hasFinishedStatus(node))) {
    const done = hasFinishedStatus(node);
    return { kind: "ok", phases: [{ spec: target, label: target, until, met: done, done, deployed: false, merged: false }] };
  }
  if (node.phases.some(p => p.incomplete)) return { kind: "unknown", reason: "incomplete plan" };
  if (until === "deployed" && !acceptsDeployment(node.status)) return { kind: "unknown", reason: "abandoned producer" };
  const ids = phases && phasesInRef(phases, node.phases.map(m => m.id));
  const marks = ids ? node.phases.filter(mark => ids.includes(mark.id)) : node.phases.filter(holdsSpecOpen);
  if (marks.some(mark => mark.retired)) return { kind: "unknown", reason: "Retired phase, check the successor of " + ref };
  if (phases && !marks.length) return { kind: "unknown", reason: `${target} has no phase ${phases}` };
  if (!phases && until !== "completed" && !marks.some(mark => mark.code !== false))
    return { kind: "unknown", reason: "no required code to verify" };
  return { kind: "ok", phases: marks.map(mark =>
    credited(target, mark, !phases && mark.code === false ? "completed" : until, `${target}#${mark.id}`)) };
}

function resolveLocal(ref: string, state: SpecState, until: WaitsUntil): Resolution {
  const ids = phasesInRef(ref, state.phases.map(phase => phase.id));
  if (!ids.length) return { kind: "unknown", reason: `no phase ${ref} in this spec` };
  const phases = state.phases.filter(phase => ids.includes(phase.id));
  return { kind: "ok", phases: phases.map(phase => credited(state.spec.name, phase, until, phase.id)) };
}
