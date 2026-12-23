import type { Result } from "../core/result";
import type { Git } from "../core/git";
import type { MergeEvidence } from "../plan/delivery-history";
import type { PrDoc } from "../plan/docs/pr-doc";
import { validateRecordDoc } from "../plan/kinds";
import { mergeProofPlan, type MergedPr } from "../plan/merge-proof";
import { prSyncPlan, staleForDoc, type IsAncestor, type PrObserved, type PrSighting } from "../plan/pr-sync";
import { PLAN_OPS } from "../plan/pr-sync-send";
import type { PlanSource } from "../plan/read-plans";
import type { PrRow } from "../pr/checks/rollup";
import { recordViewOf } from "../record/read";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { boardPrDocs, type BoardPrDocs } from "./pr-sync";

// A merge proven by this read can free a phase, so the read that proved it is taken again.
export async function withProvenMerges<T>(read: (sync?: SyncPrs) => Promise<T>): Promise<T> {
  let proven = false;
  const first = await read(async (...args) => { proven = await syncPrDocs(...args); });
  return proven ? read() : first;
}

export function observedPrDocs(specs: readonly string[], plans: PlanSource, prs: "local" | Result<PrRow[]>, isAncestor: IsAncestor, defaultBranch?: string): BoardPrDocs {
  const stale = (spec: string, doc: PrDoc, seen: PrObserved) => {
    const joined = plans.joined(spec);
    return joined !== undefined && staleForDoc(joined.spec, doc, seen, isAncestor, defaultBranch);
  };
  return boardPrDocs(specs, plans.prs, prs !== "local" && prs.ok ? prs.value : [], stale);
}

interface SeenPrs {
  sightings: readonly PrSighting[];
  merged: readonly MergedPr[];
  isAncestor: IsAncestor;
  evidence: MergeEvidence;
}

export type SyncPrs = (git: Git, seen: SeenPrs, plans: PlanSource) => Promise<void>;

// True once a merge was proven on its phases.
export async function syncPrDocs(git: Git, { sightings, merged, isAncestor, evidence }: SeenPrs, plans: PlanSource): Promise<boolean> {
  const port = gitRecordPort(git);
  if (!port) return false;
  const options = { validate: validateRecordDoc, maxOps: PLAN_OPS };
  // A sighting can put a newer PR's number on a merged document, and its merge couldn't be proven afterwards.
  const kept = sightings.length > 0 && merged.length > 0 && (await writeRecord(port, mergeProofPlan(merged, evidence), options)).kind === "landed";
  if (sightings.length > 0) await writeRecord(port, prSyncPlan(sightings, isAncestor, recordViewOf(plans.record)), options);
  return (merged.length > 0 && (await writeRecord(port, mergeProofPlan(merged, evidence), options)).kind === "landed") || kept;
}
