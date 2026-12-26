import { parseRef, phasesInRef } from "../../core/phase-ref";
import type { PhaseDoc } from "../docs/phase-doc";
import type { Plans } from "./transfer";

function singlePhase(plans: Plans, owner: string, ref: string) {
  const { target, phases } = ref.includes("#") ? parseRef(ref) : { target: owner, phases: ref };
  const plan = plans.get(target);
  if (!plan || !phases) return;
  const ids = phasesInRef(phases, plan.spec.phases);
  if (ids.length === 1) return plan.phases.find(p => p.id === ids[0]);
}

function kind(phase: PhaseDoc) {
  return phase.work ?? (phase.code ? "code" : undefined);
}

function equivalent(plans: Plans, owner: string, ref: string, target: string) {
  if (ref === target) return true;
  const old = singlePhase(plans, owner, ref);
  const next = singlePhase(plans, owner, target);
  return old && next && old.code === next.code && kind(old) === kind(next) && old.gate === next.gate;
}

export function reconcileReasons(plans: Plans, name: string, phase: PhaseDoc, redirects: ReadonlyMap<string, string[]>, original: PhaseDoc["why"]) {
  if (!phase.why) return;
  const candidates = new Map<string, Set<string>>();
  for (const [ref, targets] of redirects) {
    const reason = phase.why[ref];
    const [target] = targets;
    if (!target || !reason || targets.length !== 1 || !equivalent(plans, name, ref, target)) continue;
    const lines = candidates.get(target) ?? new Set();
    candidates.set(target, lines.add(reason));
  }
  const kept = new Map<string, string>();
  for (const target of new Set([...redirects.values()].flat())) {
    const supplied = phase.why[target] !== original?.[target] && phase.why[target];
    const options = candidates.get(target);
    if (supplied) kept.set(target, supplied);
    else if (options && options.size > 1) throw Error(`phase ${phase.id}: conflicting reasons for ${target}, supply a fresh why`);
    else if (options?.size) kept.set(target, [...options][0]!);
  }
  if (kept.size) phase.why = Object.fromEntries(kept);
  else delete phase.why;
}
