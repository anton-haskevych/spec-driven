import type { PhaseState } from "./spec-state";
import { normalizedRef, parseRef, phasesInRef } from "./phase-ref";
import type { WorkKind } from "./work-kind";

export function acceptsDeployment(status: string | undefined) {
  return status !== "abandoned";
}

interface Obligation {
  work?: WorkKind;
  retired?: true;
  required?: boolean;
}

// Whether this phase must finish for the spec as a whole. Named obligations always stand.
export function holdsSpecOpen({ work, retired, required }: Obligation): boolean {
  return !retired && work !== "ask" && (work !== "check" || !!required);
}

interface Consumer extends Obligation {
  id: string;
  done: boolean;
  openAfterDeploy?: boolean;
  waits?: string[];
}

export function requiredChecks(plans: ReadonlyMap<string, readonly Consumer[]>): Map<string, Set<string>> {
  const required = new Map<string, Set<string>>();
  for (const [owner, phases] of plans) {
    for (const phase of phases) {
      if (phase.retired || (phase.done && !phase.openAfterDeploy)) continue;
      for (const raw of phase.waits ?? []) {
        const ref = normalizedRef(raw);
        const { target, phases: named } = ref.includes("#") || plans.has(ref) ? parseRef(ref) : { target: owner, phases: ref };
        const all = plans.get(target);
        if (!named || !all?.some(p => p.work === "check")) continue;
        const ids = phasesInRef(named, all.map(p => p.id));
        for (const check of all) {
          if (check.work !== "check" || check.retired || !ids.includes(check.id) || (owner === target && phase.id === check.id)) continue;
          const needed = required.get(target) ?? new Set<string>();
          needed.add(check.id);
          required.set(target, needed);
        }
      }
    }
  }
  return required;
}

// Whether nothing of a phase is left to do or to send. Merged, shipped and landed are other questions (plan/delivery-history.ts,
// crew/landed-work.ts).
export const phaseFinished = ({ done, pendingPush }: Pick<PhaseState, "done" | "pendingPush">): boolean => done && !pendingPush;
