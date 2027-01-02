import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { waitDetail } from "../core/wait-reasons";
import { resolvePhaseRef } from "../ready/refs";
import type { RecordOp } from "../record/plan-writes";
import type { AskingPlan, RecordPlan } from "../record/write";
import { mergeProofs, shipment, type Kept, type MergeEvidence } from "./delivery-history";
import type { PhaseDoc } from "./docs/phase-doc";
import { prGroupOf, type PrDoc } from "./docs/pr-doc";
import { NO_PRS, type SpecPrs } from "./spec-prs";
import { phaseDocPath } from "./kinds";
import { awaitsRelease, protectTracking, tracksReleases } from "./live-candidates";
import { docsAfterMerge, readSpecPrDocs } from "./pr-sync";
import { phaseDocDone, readWritablePlan, type JoinedPlan } from "./state-source";

export interface MergedPr {
  spec: string;
  number: number;
  head?: string;
  mergedSha?: string;
}

// Planned at the tip, from the PR document as it is there: whoever recorded the merge, and with which version.
export function mergeProofPlan(merged: readonly MergedPr[], evidence: Kept<MergeEvidence>): RecordPlan;
export function mergeProofPlan(merged: readonly MergedPr[], evidence: MergeEvidence): AskingPlan;
export function mergeProofPlan(merged: readonly MergedPr[], evidence: MergeEvidence): RecordPlan {
  return (view) => {
    const ops: RecordOp[] = [];
    for (const spec of new Set(merged.map((pr) => pr.spec))) {
      const plan = readWritablePlan(view, spec);
      if (!plan) continue;
      const docs = readSpecPrDocs(view, spec);
      const proofs = merged.filter((pr) => pr.spec === spec).flatMap((pr) => proofsOf(plan, docs, pr, evidence));
      if (proofs.length) protectTracking(view, [spec], ops);
      for (const phase of plan.phases) {
        const proven = proofs.filter((proof) => proof.phase === phase.id).map((proof) => proof.merge);
        if (proven.length) ops.push({ op: "update", path: phaseDocPath(spec, phase.id), patch: { merges: [...(phase.merges ?? []), ...proven] } });
      }
    }
    return ops.length ? { ops, message: `record: merge of ${merged.map((pr) => `${pr.spec} #${pr.number}`).join(", ")} verified` } : { unchanged: true };
  };
}

function proofsOf(plan: JoinedPlan, docs: readonly PrDoc[], { number, head, mergedSha }: MergedPr, evidence: MergeEvidence) {
  if (mergedSha && !tracksReleases(plan)) return [];
  return docs.filter(doc => doc.number === number && (!mergedSha || (doc.headRefOid === head && doc.mergedSha === mergedSha))).flatMap((doc) => mergeProofs(plan.phases, docs, doc, evidence));
}

interface MergeWait {
  detail?: string;
  // The open phase that waits, then the producer it waits for.
  phase: string;
  spec: string;
  id: string;
}

export function mergeWaits(state: SpecState, nodes: ReadonlyMap<string, SpecNode>): MergeWait[] {
  return state.phases.filter((phase) => !phase.done).flatMap((phase) => phase.edges.needsMerged.flatMap((ref) => {
    const resolved = resolvePhaseRef(ref, state, nodes, "merged");
    const detail = waitDetail(phase, ref);
    return resolved.kind === "unknown" ? [] : resolved.phases.flatMap(({ spec, id, met, until }) =>
      !met && id && until === "merged" ? [{ ...(detail && { detail }), phase: phase.id, spec, id }] : []);
  }));
}

export interface MergeWorld {
  states: ReadonlyMap<string, SpecState>;
  nodes: ReadonlyMap<string, SpecNode>;
  joined(spec: string): JoinedPlan | undefined;
  specPrs(spec: string): SpecPrs | undefined;
}

export interface OwedMerge extends MergedPr {
  // The phases this read could prove. On a board also those that a settle may still prove (board/seen-merges.ts).
  phases: string[];
}

// Merged PRs with proof that isn't on their phases yet. An older plugin records the merge alone and a write can fail, so
// this asks again on every read. A finished spec nobody waits for is left as it is, unless its PR saved what it carried or a late
// tick makes work look new.
export function owedMerges({ states, nodes, joined, specPrs }: MergeWorld, evidenceOf: (spec: string) => MergeEvidence): OwedMerge[] {
  const waited = new Set([...states.values()].flatMap((state) => mergeWaits(state, nodes)).map(({ spec }) => spec));
  return [...new Set([...states.keys(), ...waited])].flatMap((spec) => {
    const plan = joined(spec);
    if (!plan) return [];
    const prs = specPrs(spec) ?? NO_PRS, docs = docsAfterMerge(plan.spec, prs.docs);
    const open = waited.has(spec) || (tracksReleases(plan) && plan.phases.some(awaitsRelease)) || plan.phases.some((phase) => !phase.retired && !phaseDocDone(phase)) || plan.phases.some((phase) => looksNew(phase, { ...prs, docs }));
    const evidence = evidenceOf(spec);
    return docs.filter((doc) => open || doc.delivery).flatMap((doc) => {
      if (doc.number === undefined) return [];
      const phases = mergeProofs(plan.phases, docs, doc, evidence).map((proof) => proof.phase);
      return phases.length ? [{ spec, number: doc.number, phases }] : [];
    });
  });
}

// Only the proof can say that this work was in the PR after all.
function looksNew(phase: PhaseDoc, prs: SpecPrs): boolean {
  return phase.code && !phase.retired && prs.docs.some(({ group, state }) => group === prGroupOf(phase) && state === "merged") && shipment(phase, prs) === "owed";
}
