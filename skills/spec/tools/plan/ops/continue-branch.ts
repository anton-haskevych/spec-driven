import { isDeepStrictEqual } from "node:util";
import { notOpenedPrDoc, prBranch, type PrDoc } from "../docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../docs/default-pr-group";
import { shipsAloneIn } from "../docs/spec-branch-rules";
import { shipment, unprovenShipped, type HeadEvidence, type Kept } from "../delivery-history";
import type { PhaseDoc } from "../docs/phase-doc";
import { prDocPath } from "../kinds";
import { specPrs } from "../spec-prs";
import { phaseDocDone, readWritablePlan, type JoinedPlan } from "../state-source";
import { isArchivedPr, readSpecPrDocs } from "../pr-sync";
import { specBranchPlan, type SpecBranchIntent } from "./spec-branch";
import type { AskingPlan, RecordPlan } from "../../record/write";
import type { RecordView } from "../../record/view";

// Lanes with work no PR has shipped: open phases, and phases finished after the merge.
export function unfinishedGroups(plan: JoinedPlan, docs: readonly PrDoc[], evidence?: HeadEvidence) {
  const prs = specPrs(docs), groups = new Set<string>(), unknown = new Set<string>(), phases = new Set<string>();
  for (const phase of plan.phases) {
    if (!phase.code || phase.retired || !phase.pr) continue;
    const credit = phaseDocDone(phase) ? shipment(phase, prs, evidence) : "owed";
    if (credit === "shipped") continue;
    if (credit === "unknown") unknown.add(phase.pr);
    groups.add(phase.pr);
    phases.add(phase.id);
  }
  return { groups, unknown, phases };
}

export function unchangedDelivery(view: RecordView, before: JoinedPlan, docs: PrDoc[]) {
  const spec = before.spec.name;
  return isDeepStrictEqual(readWritablePlan(view, spec), before) && isDeepStrictEqual(readSpecPrDocs(view, spec), docs);
}

// Continue a merged delivery without rewriting any task, approval or assignment.
// Keep the original PR under its own group. Only unfinished lanes need a new delivery. A shipped phase whose merge can't
// be proven stays with the original PR, because its lane's document starts over.
export function continuePlan(intent: SpecBranchIntent, before: JoinedPlan, docs: PrDoc[], endedAt?: string, evidence?: Kept<HeadEvidence>): RecordPlan;
export function continuePlan(intent: SpecBranchIntent, before: JoinedPlan, docs: PrDoc[], endedAt?: string, evidence?: HeadEvidence): AskingPlan;
export function continuePlan(intent: SpecBranchIntent, before: JoinedPlan, docs: PrDoc[], endedAt?: string, evidence?: HeadEvidence): RecordPlan {
  return view => {
    const { spec } = intent;
    const plan = before;
    if (spec !== before.spec.name || !unchangedDelivery(view, before, docs))
      return { refused: "The spec changed. Check current work before continuing." };
    const prior = docs.find(d => d.group === DEFAULT_PR_GROUP);
    const { groups, unknown } = unfinishedGroups(plan, docs, evidence);
    const unread = [...unknown].find(group => !shipsAloneIn(intent, group));
    if (unread) return { refused: "Cannot verify the merged commits for lane " + unread };
    if (!intent.isolated || plan.spec.specBranch || !prior?.number || prior.state !== "merged" || !prior.mergedSha
      || !groups.size || plan.phases.some(p => p.code && !p.retired && !p.pr))
      return { refused: "Expected a merged integration PR with unfinished named lanes." };
    const filed = plan.phases.filter(p => p.pr && groups.has(p.pr) && docs.some(d => d.group === p.pr && isArchivedPr(d) && d.branch !== prBranch(spec, d.group)));
    if (filed.length) return { refused: filed.map(p => "phase " + p.id + " has new work but is filed with a shipped PR. Give it a lane: phase set " + spec + " " + p.id + " --pr <group>").join("; ") };
    // The PR that this one goes on from was the last to end, so a tick after it is new for every lane.
    const ended = specPrs(docs, new Map(endedAt ? docs.flatMap(({ number }) => number ? [[number, endedAt]] : []) : []));
    const stays = (p: PhaseDoc) => !!p.pr && groups.has(p.pr) && !shipsAloneIn(intent, p.pr) && unprovenShipped(p, ended, evidence);
    const next = specBranchPlan(intent, { stays, branch: prior.branch, endsRelease: true })(view);
    if (!("ops" in next)) return next;
    for (const group of groups) {
      if (shipsAloneIn(intent, group)) continue;
      const doc = docs.find(d => d.group === group);
      if (!doc || doc.branch !== prBranch(spec, group)) return { refused: "Unverified lane " + group };
      if (doc.state === "not-opened" && !doc.number) continue;
      // An earlier release may have shipped it, and it sat out the ones since.
      const shippedBy = [prior, ...docs.filter(isArchivedPr)].some(d => d.number === doc.number && d.mergedSha === doc.mergedSha);
      if (doc.state !== "merged" || !shippedBy)
        return { refused: "Check existing delivery for lane " + group };
      next.ops.push({ op: "replace", path: prDocPath(spec, group), doc: notOpenedPrDoc(spec, group) });
    }
    next.message = "record: continue " + spec + " after #" + prior.number + " from " + intent.cutFrom.slice(0, 12);
    return next;
  };
}
