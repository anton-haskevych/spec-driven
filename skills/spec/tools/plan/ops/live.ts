import { requiredChecks } from "../../core/spec-completion";
import type { SpecDocs } from "../../core/spec-docs";
import { specStateFrom } from "../../core/spec-state";
import { stateMarks, type PhaseMark } from "../../graph/nodes";
import { joinedPhaseMarks, phaseComplete, readJoinedPlan } from "../state-source";
import { statusDue } from "../../close/plan-facts";
import type { RecordOp } from "../../record/plan-writes";
import type { RecordView } from "../../record/view";
import type { RecordPlan } from "../../record/write";
import type { PhaseMerge } from "../docs/delivery-doc";
import { phaseDocPath, specDocPath } from "../kinds";
import { openPlans, protectTracking, releaseCandidates } from "../live-candidates";

export type ReleaseProof = Pick<PhaseMerge, "number" | "head"> & ({ policy: "automatic" } | { policy: "gate"; gate: string });
export interface Publication {
  files?: readonly SpecDocs[];
  allowed: readonly string[];
  blocked: ReadonlySet<string>;
}

function publishedChecks(view: RecordView, files: readonly SpecDocs[] = []) {
  const marks = new Map<string, PhaseMark[]>();
  for (const path of view.paths()) {
    const name = /^specs\/([^/]+)\/spec\.json$/.exec(path)?.[1];
    if (!name) continue;
    const plan = readJoinedPlan(view, name);
    marks.set(name, plan ? joinedPhaseMarks(plan) : []);
  }
  for (const spec of files) {
    if (!marks.has(spec.name)) marks.set(spec.name, stateMarks(specStateFrom(spec, spec.read)));
  }
  return requiredChecks(marks);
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
    const plans = openPlans(view);
    const checks = plans.some(plan => plan.phases.some(p => p.work === "check")) ? publishedChecks(view, fresh.files) : new Map<string, Set<string>>();
    for (const plan of plans) {
      const { name, release } = plan.spec;
      if (only && name !== only) continue;
      if (changed.has(name) || fresh.blocked.has(name) || (release && !release.sealed)) continue;
      if (candidates.some(row => row.spec === name)) tracking.push(name);
      const phases = plan.phases.map(phase => {
        if (!eligible.some(row => row.spec === name && row.phase === phase.id)) return phase;
        ops.push({ op: "update", path: phaseDocPath(name, phase.id), patch: { deployed: day } });
        return { ...phase, deployed: day };
      });
      if (statusDue({ ...plan, phases }, fresh.allowed, checks.get(name) ?? new Set()) === "done") {
        const followUps = phases.filter(p => !p.retired && !phaseComplete(p)).map(p => p.id);
        ops.push({ op: "update", path: specDocPath(name), patch: { status: "done", ...(followUps.length && { followUps }) } });
      }
    }
    protectTracking(view, tracking, ops);
    return ops.length ? { ops, message: "record: confirm releases and finish completed specs" } : { unchanged: true };
  };
}
