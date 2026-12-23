import { isDeepStrictEqual } from "node:util";
import { DEFAULT_PR_GROUP, notOpenedPrDoc, prBranch, type PrDoc } from "../docs/pr-doc";
import { shipsAloneIn } from "../docs/spec-branch-rules";
import { phaseShipped, unprovenShipped } from "../delivery-history";
import { phaseDocPath, prDocPath, specDocPath } from "../kinds";
import { phaseDocDone, readWritablePlan, type JoinedPlan } from "../state-source";
import { readSpecPrDocs } from "../pr-sync";
import { specBranchPlan, type SpecBranchIntent } from "./spec-branch";
import type { RecordOp } from "../../record/plan-writes";
import type { RecordPlan } from "../../record/write";

// Lanes with work no PR has shipped: open phases, and phases finished after the merge.
export function unfinishedGroups(plan: JoinedPlan, docs: readonly PrDoc[]) {
  return new Set(plan.phases.flatMap(p => p.code && !p.retired && p.pr && (!phaseDocDone(p) || !phaseShipped(p, docs)) ? [p.pr] : []));
}

// Continue a merged delivery without rewriting any task, approval or assignment.
// Keep the original PR under its own group. Only unfinished lanes need a new delivery. A shipped phase whose merge can't
// be proven stays with the original PR, because its lane's document starts over.
export function continuePlan(intent: SpecBranchIntent, before: JoinedPlan, docs: PrDoc[], endedAt?: string): RecordPlan {
  return view => {
    const { spec } = intent;
    const plan = readWritablePlan(view, spec);
    if (!plan || !isDeepStrictEqual(plan, before) || !isDeepStrictEqual(readSpecPrDocs(view, spec), docs))
      return { refused: "The spec changed. Check current work before continuing." };
    const prior = docs.find(d => d.group === DEFAULT_PR_GROUP);
    const groups = unfinishedGroups(plan, docs);
    if (!intent.isolated || plan.spec.specBranch || !prior?.number || prior.state !== "merged" || !prior.mergedSha
      || !groups.size || plan.phases.some(p => p.code && !p.retired && !p.pr))
      return { refused: "Expected a merged integration PR with unfinished named lanes." };
    const archive = "pr" + prior.number;
    if (docs.some(d => d.group.toLowerCase() === archive) || plan.phases.some(p => p.pr?.toLowerCase() === archive))
      return { refused: "PR history group already in use: " + archive };
    const next = specBranchPlan(intent)(view);
    if (!("ops" in next)) return next;
    const moved = plan.phases.filter(p => p.pr && groups.has(p.pr) && !shipsAloneIn(intent, p.pr) && unprovenShipped(p, docs, endedAt));
    if (moved.length) next.ops = next.ops.map(op => op.op === "update" && op.path === specDocPath(spec) ? { ...op, patch: { ...op.patch, planVersion: plan.spec.planVersion + 1 } } : op);
    next.ops.push(...moved.map(({ id }): RecordOp => ({ op: "update", path: phaseDocPath(spec, id), patch: { pr: archive } })));
    next.ops.push({ op: "create", path: prDocPath(spec, archive), doc: { ...prior, group: archive } });
    for (const group of groups) {
      if (shipsAloneIn(intent, group)) continue;
      const doc = docs.find(d => d.group === group);
      if (!doc || doc.branch !== prBranch(spec, group)) return { refused: "Unverified lane " + group };
      if (doc.state === "not-opened" && !doc.number) continue;
      if (doc.state !== "merged" || doc.number !== prior.number || doc.mergedSha !== prior.mergedSha)
        return { refused: "Check existing delivery for lane " + group };
      next.ops.push({ op: "replace", path: prDocPath(spec, group), doc: notOpenedPrDoc(spec, group) });
    }
    next.message = "record: continue " + spec + " after #" + prior.number + " from " + intent.cutFrom.slice(0, 12);
    return next;
  };
}
