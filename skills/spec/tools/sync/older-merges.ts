import { fullCommit } from "../core/commit";
import { uncoveredTasks, type MergeEvidence } from "../plan/delivery-history";
import { prGroupOf } from "../plan/docs/pr-doc";
import { validateRecordDoc } from "../plan/kinds";
import { awaitsRelease, openPlans } from "../plan/live-candidates";
import { mergeProofPlan, type MergedPr } from "../plan/merge-proof";
import { docsAfterMerge, readSpecPrDocs } from "../plan/pr-sync";
import { failureOf, PLAN_OPS } from "../plan/pr-sync-send";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { writeRecord } from "../record/write";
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

export async function recordOlderMerges(record: RecordPort, evidence: MergeEvidence, merged: MergedPr[]) {
  const result = await guardedWrite(() => writeRecord(record, mergeProofPlan(merged, evidence), { validate: validateRecordDoc, maxOps: PLAN_OPS }));
  return result.ok ? failureOf(result.value) : result.reason;
}
