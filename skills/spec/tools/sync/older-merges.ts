import { fullCommit } from "../core/commit";
import { uncoveredTasks } from "../plan/delivery-history";
import { prGroupOf } from "../plan/docs/pr-doc";
import { awaitsRelease, openPlans } from "../plan/live-candidates";
import { mergeProofPlan, type MergedPr } from "../plan/merge-proof";
import { docsAfterMerge, readSpecPrDocs } from "../plan/pr-sync";
import type { JudgedBy } from "../plan/seen-prs";
import type { SpecEvidence } from "../plan/spec-evidence";
import { writeSpecs, type Unwritten } from "../plan/write-specs";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { guardedWrite } from "../runtime/write-guard";

export function olderMerges(view: RecordView) {
  return openPlans(view).flatMap(({ spec, phases }) => {
    const groups = new Set(phases.filter(phase => awaitsRelease(phase) && uncoveredTasks(phase).length).map(prGroupOf));
    if (!groups.size) return [];
    const docs = docsAfterMerge(spec, readSpecPrDocs(view, spec.name));
    const wanted = new Set(docs.filter(doc => groups.has(doc.group) && doc.state === "merged").map(doc => doc.number));
    return docs.flatMap(({ number, state, headRefOid: head, mergedSha }) =>
      number && wanted.has(number) && state === "merged" && head && fullCommit(head) && mergedSha && fullCommit(mergedSha)
        ? [{ spec: spec.name, number, head, mergedSha, tasks: [] }] : []);
  });
}

// Only what can be proven goes to the board. Git is asked before.
export async function recordOlderMerges(record: RecordPort, view: RecordView, evidence: SpecEvidence, merged: readonly MergedPr[]): Promise<Unwritten> {
  const proof = (spec: string, by: JudgedBy) => mergeProofPlan(merged.filter((pr) => pr.spec === spec), by.evidence);
  const provable = [...new Set(merged.map(({ spec }) => spec))].filter((spec) => "ops" in proof(spec, evidence.asking(spec))(view));
  const result = await guardedWrite(() => writeSpecs(record, provable, (spec) => proof(spec, evidence.kept(spec))));
  return result.ok ? result.value : { why: result.reason, specs: new Map() };
}
