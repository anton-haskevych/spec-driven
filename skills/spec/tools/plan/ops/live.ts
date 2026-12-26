import { statusDue } from "../../close/plan-facts";
import type { RecordOp } from "../../record/plan-writes";
import type { RecordView } from "../../record/view";
import type { RecordPlan } from "../../record/write";
import type { PhaseMerge } from "../docs/delivery-doc";
import { phaseDocPath, specDocPath } from "../kinds";
import { openPlans, protectTracking, releaseCandidates } from "../live-candidates";

export type ReleaseProof = Pick<PhaseMerge, "number" | "head"> & ({ policy: "automatic" } | { policy: "gate"; gate: string });
export interface Publication {
  allowed: readonly string[];
  blocked: ReadonlySet<string>;
}

function released(merge: PhaseMerge, proof: ReleaseProof | undefined): boolean {
  return proof?.number === merge.number && proof.head === merge.head
    && (proof.policy === "automatic" || proof.gate === merge.passedGate);
}

function changedSpecs(before: RecordView, now: RecordView): Set<string> {
  const changed = new Set<string>();
  for (const path of new Set([...before.paths(), ...now.paths()])) {
    const name = /^specs\/([^/]+)\//.exec(path)?.[1];
    if (name && before.version(path) !== now.version(path)) changed.add(name);
  }
  return changed;
}

export function livePlan(observed: RecordView, proofs: ReadonlyMap<string, ReleaseProof>, day: string, current: () => Publication | undefined, only?: string): RecordPlan {
  return view => {
    const fresh = current();
    if (!fresh) return { refused: "published policy or local work changed" };
    const changed = changedSpecs(observed, view);
    const candidates = releaseCandidates(view);
    const eligible = candidates.filter(row => row.merges.every(merge => released(merge, proofs.get(merge.mergedSha))));
    const ops: RecordOp[] = [], tracking: string[] = [];
    for (const plan of openPlans(view)) {
      const { name, release } = plan.spec;
      if (only && name !== only) continue;
      if (changed.has(name) || fresh.blocked.has(name) || (release && !release.sealed)) continue;
      if (candidates.some(row => row.spec === name)) tracking.push(name);
      const phases = plan.phases.map(phase => {
        if (!eligible.some(row => row.spec === name && row.phase === phase.id)) return phase;
        ops.push({ op: "update", path: phaseDocPath(name, phase.id), patch: { deployed: day } });
        return { ...phase, deployed: day };
      });
      if (statusDue({ ...plan, phases }, fresh.allowed) === "done")
        ops.push({ op: "update", path: specDocPath(name), patch: { status: "done" } });
    }
    protectTracking(view, tracking, ops);
    return ops.length ? { ops, message: "record: confirm releases and finish completed specs" } : { unchanged: true };
  };
}
