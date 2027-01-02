import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import { parseJson } from "../core/json";
import { DEFAULT_PR_GROUP } from "./docs/default-pr-group";
import { deliveryBranch, readPrDoc, type PrDoc } from "./docs/pr-doc";
import { shipsAloneIn } from "./docs/spec-branch-rules";
import { readSpecDoc, type SpecBranch } from "./docs/spec-doc";
import { prDocPath, specDocPath } from "./kinds";
import { localHeads } from "./merge-evidence";
import { unfinishedGroups } from "./ops/continue-branch";
import type { PlanSource } from "./read-plans";

// The merge removes specBranch. Recover its actual ship-alone choices from
// the transition in record history, including for pre-upgrade runs.
export function priorCut(git: Git, spec: string, tip: string, merged: PrDoc) {
  const path = specDocPath(spec);
  const end = git.out(["--no-replace-objects", "log", "-1", "--format=%H", "-S", '"specBranch"', tip, "--", path]);
  if (!end.ok) return;
  if (!end.value) return "independent" as const;
  if (!fullCommit(end.value)) return;
  const old = git.out(["--no-replace-objects", "show", end.value + "^:" + path]);
  const result = git.out(["--no-replace-objects", "show", end.value + ":" + prDocPath(spec, DEFAULT_PR_GROUP)]);
  const cut = old.ok && readSpecDoc(parseJson(old.value)).doc?.specBranch;
  const doc = result.ok && readPrDoc(parseJson(result.value)).doc;
  if (cut && doc && doc.state === "merged" && doc.number === merged.number && doc.mergedSha === merged.mergedSha
    && deliveryBranch(spec, cut) === merged.branch) return cut;
}

export interface DeliveryGap {
  spec: string;
  number: number;
  // The shared one that was merged.
  branch: string;
  groups: ReadonlySet<string>;
  phases: ReadonlySet<string>;
  verifiedLayout: boolean;
}

interface PreviousDelivery {
  previousCut?: SpecBranch;
  gap?: DeliveryGap;
}

export function previousDelivery(git: Git, plans: PlanSource, spec: string): PreviousDelivery {
  const plan = plans.joined(spec);
  if (!plan || plan.spec.specBranch) return {};
  const docs = plans.prs(spec) ?? [];
  const last = docs.find(doc => doc.group === DEFAULT_PR_GROUP);
  if (last?.state !== "merged" || !last.number) return {};
  const remaining = unfinishedGroups(plan, docs, localHeads(git));
  if (!remaining.groups.size) return {};
  const { record } = plans;
  const tip = record.kind === "read" && record.view.tip;
  const previous = tip && tip.kind === "at" ? priorCut(git, spec, tip.sha, last) : undefined;
  const shared = docs.some(doc => doc !== last && doc.number === last.number && doc.mergedSha === last.mergedSha);
  if (previous === "independent" && !shared) return {};
  const cut = previous === "independent" ? undefined : previous;
  const alone = cut ?? plan.spec.release?.sealed;
  const groups = new Set([...remaining.groups].filter(group => {
    if (alone) return !shipsAloneIn(alone, group);
    const doc = docs.find(each => each.group === group);
    return !doc?.headRefOid || doc.number === last.number;
  }));
  if (!groups.size) return { previousCut: cut };
  const phases = new Set(plan.phases.filter(p => p.pr && groups.has(p.pr) && remaining.phases.has(p.id)).map(p => p.id));
  return { previousCut: cut, gap: { spec, number: last.number, branch: last.branch, groups, phases, verifiedLayout: !!cut } };
}
