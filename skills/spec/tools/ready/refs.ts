import { holdsSpecOpen } from "../core/spec-completion";
import type { WaitsUntil } from "../core/phase-edges";
import type { SpecState } from "../core/spec-state";
import { hasFinishedStatus, isFinished, type SpecNode } from "../graph/nodes";
import { normalizedRef, parseRef, phasesInRef } from "../core/phase-ref";

export interface ResolvedPhase {
  label: string;
  done: boolean;
  deployed: boolean;
  merged: boolean;
  unshipped?: boolean;
}

export function satisfies(phase: Omit<ResolvedPhase, "label">, until: WaitsUntil): boolean {
  if (until === "merged") return phase.merged;
  return until === "completed" ? phase.done : phase.done && phase.deployed;
}

interface PhaseFacts {
  done: boolean;
  deployed: boolean;
  merged?: boolean;
  unshipped?: boolean;
  openAfterDeploy?: boolean;
}

// A deployment date can outlive a task added later. Dependents get no credit until that task has its own phase.
function credited(label: string, { done, deployed, merged = false, unshipped, openAfterDeploy }: PhaseFacts): ResolvedPhase {
  return openAfterDeploy ? { label, done: false, deployed: false, merged: false } : { label, done, deployed, merged, ...(unshipped && { unshipped }) };
}

export type Resolution = { kind: "ok"; phases: ResolvedPhase[] } | { kind: "unknown"; reason: string };

export function resolvePhaseRef(rawRef: string, state: SpecState, nodes: ReadonlyMap<string, SpecNode>): Resolution {
  const ref = normalizedRef(rawRef);
  if (!ref.includes("#") && !nodes.has(ref)) return resolveLocal(ref, state);
  const { target, phases } = parseRef(ref);
  const node = nodes.get(target);
  if (!node) return { kind: "unknown", reason: `no spec named ${target}` };
  if (!phases && (node.phases.length === 0 || hasFinishedStatus(node))) return { kind: "ok", phases: [wholeSpecMark(node)] };
  if (!phases && node.phases.some(p => p.incomplete)) return { kind: "unknown", reason: "incomplete plan" };
  const marks = phases ? node.phases.filter((mark) => phasesInRef(phases, node.phases.map((m) => m.id)).includes(mark.id)) : node.phases.filter(holdsSpecOpen);
  if (!phases && !marks.length) return { kind: "ok", phases: [] };
  if (phases && marks.some(mark => mark.retired)) return { kind: "unknown", reason: "Retired phase, check the successor of " + ref };
  if (marks.length === 0) return { kind: "unknown", reason: `${target} has no phase ${phases ?? ""}`.trim() };
  return { kind: "ok", phases: marks.map((mark) => credited(`${target}#${mark.id}`, mark)) };
}

// A spec with no phases yet (still in prep), or closed by its status, is met as a whole once it is finished.
function wholeSpecMark(node: SpecNode): ResolvedPhase {
  const finished = isFinished(node);
  return { label: node.spec.name, done: finished, deployed: finished, merged: node.phases.length > 0 && node.phases.filter(holdsSpecOpen).every((phase) => phase.merged) };
}

function resolveLocal(ref: string, state: SpecState): Resolution {
  const ids = phasesInRef(ref, state.phases.map((phase) => phase.id));
  if (ids.length === 0) return { kind: "unknown", reason: `no phase ${ref} in this spec` };
  const phases = state.phases.filter((phase) => ids.includes(phase.id));
  return { kind: "ok", phases: phases.map((phase) => credited(phase.id, { ...phase, merged: phase.merged || (!phase.code && phase.done) })) };
}
