import { withoutUndefined } from "../../core/read-fields";
import type { RecordOp } from "../../record/plan-writes";
import type { RecordView } from "../../record/view";
import type { RecordPlan } from "../../record/write";
import { DEFAULT_PR_GROUP, notOpenedPrDoc, prBranch, readPrDoc, type PrDoc } from "../docs/pr-doc";
import { specBranchProblems } from "../docs/spec-branch-rules";
import type { SpecBranch } from "../docs/spec-doc";
import { phaseDocPath, prDocPath, specDocPath } from "../kinds";
import { readWritablePlan, type JoinedPlan } from "../state-source";

export interface SpecBranchIntent {
  spec: string;
  cutFrom: string;
  cutAt?: string;
  shipAlone: string[];
}

// Not a registered plan runner: a queued half-start could land after the cut (ledger:
// decision-spec-branch-mode-starts-and-ends-in-one-record-write), so callers land it with writeRecord.
export function specBranchPlan(intent: SpecBranchIntent): RecordPlan {
  return (view) => {
    const plan = readWritablePlan(view, intent.spec);
    if (!plan) return { refused: `${intent.spec} is not on the board; spec-branch mode needs the record (spec.ts join ${intent.spec})` };
    if (plan.spec.specBranch) return { unchanged: true };
    const specBranch: SpecBranch = withoutUndefined({ cutFrom: intent.cutFrom, cutAt: intent.cutAt, shipAlone: intent.shipAlone });
    const problems = specBranchStartProblems(plan, specBranch);
    if (problems.length > 0) return { refused: problems.join("; ") };
    const defaultDoc = defaultPrDoc(view, intent.spec);
    const filed = defaultDoc?.number === undefined ? undefined : fileShippedPr(plan, defaultDoc, defaultDoc.number);
    const docOp: RecordOp[] = defaultDoc ? [] : [{ op: "create", path: prDocPath(intent.spec, DEFAULT_PR_GROUP), doc: notOpenedPrDoc(intent.spec, DEFAULT_PR_GROUP) }];
    const planVersion = filed?.moved.length ? { planVersion: plan.spec.planVersion + 1 } : {};
    return {
      ops: [{ op: "update", path: specDocPath(intent.spec), patch: { specBranch, ...planVersion } }, ...docOp, ...(filed?.ops ?? [])],
      message: `record: spec-branch ${intent.spec} from ${intent.cutFrom.slice(0, 7)}${filed?.line ?? ""}`,
    };
  };
}

// Phases read their stage from their group's PR, so the ones that shipped in the old PR keep it under a group of their own.
function fileShippedPr(plan: JoinedPlan, shipped: PrDoc, number: number): { ops: RecordOp[]; moved: string[]; line: string } {
  const spec = plan.spec.name;
  const group = `pr${number}`;
  const moved = plan.phases.filter((phase) => phase.code && phase.pr === undefined).map((phase) => phase.id);
  const reset: RecordOp = { op: "replace", path: prDocPath(spec, DEFAULT_PR_GROUP), doc: notOpenedPrDoc(spec, DEFAULT_PR_GROUP) };
  if (moved.length === 0) return { ops: [reset], moved, line: ` · #${number} left group default` };
  return {
    ops: [
      ...moved.map((id): RecordOp => ({ op: "update", path: phaseDocPath(spec, id), patch: { pr: group } })),
      { op: "create", path: prDocPath(spec, group), doc: { ...shipped, group, branch: prBranch(spec, group) } },
      reset,
    ],
    moved,
    line: ` · #${number} filed under PR group ${group} (phase${moved.length > 1 ? "s" : ""} ${moved.join(", ")})`,
  };
}

export function specBranchStartProblems(plan: JoinedPlan, specBranch: SpecBranch): string[] {
  const spec = plan.spec.name;
  const groups = new Set(plan.phases.filter((phase) => phase.code && phase.pr !== undefined).map((phase) => phase.pr?.toLowerCase()));
  return [
    ...specBranch.shipAlone.filter((group) => !groups.has(group.toLowerCase())).map((group) => `ship-alone ${group} is not a PR group of ${spec}`),
    ...specBranchProblems({ ...plan.spec, specBranch }, plan.phases),
  ];
}

export function defaultPrDoc(view: RecordView, spec: string): PrDoc | undefined {
  return readPrDoc(view.doc(prDocPath(spec, DEFAULT_PR_GROUP))).doc;
}
