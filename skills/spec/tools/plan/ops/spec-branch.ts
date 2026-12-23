import type { RecordOp } from "../../record/plan-writes";
import type { RecordView } from "../../record/view";
import type { RecordPlan } from "../../record/write";
import { deliveryBranch, notOpenedPrDoc, prBranch, readPrDoc, type PrDoc } from "../docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../docs/default-pr-group";
import { specBranchProblems } from "../docs/spec-branch-rules";
import type { PhaseDoc } from "../docs/phase-doc";
import type { SpecBranch } from "../docs/spec-doc";
import { phaseDocPath, prDocPath, specDocPath } from "../kinds";
import { archiveGroup, isArchivedPr, readSpecPrDocs } from "../pr-sync";
import { readWritablePlan, type JoinedPlan } from "../state-source";

export interface SpecBranchIntent extends SpecBranch {
  spec: string;
}

// How the previous PR is filed: phases that stay with it, and the branch it keeps.
interface Filing {
  stays?: (phase: PhaseDoc) => boolean;
  branch?: string;
  // Continuing after the merge is the one way a new branch may end the release.
  endsRelease?: true;
}

// Not a registered plan runner: a queued half-start could land after the cut (ledger:
// decision-spec-branch-mode-starts-and-ends-in-one-record-write), so callers land it with writeRecord.
export function specBranchPlan(intent: SpecBranchIntent, filing: Filing = {}): RecordPlan {
  return (view) => {
    const plan = readWritablePlan(view, intent.spec);
    if (!plan) return { refused: `${intent.spec} is not on the board; spec-branch mode needs the record (spec.ts join ${intent.spec})` };
    if (plan.spec.specBranch) return { unchanged: true };
    if (plan.spec.release && !filing.endsRelease) return { refused: `${intent.spec} has a release under way, asked for by ${plan.spec.release.askedBy}; its overseer's crew continue publishes the next branch after the merge` };
    const { spec, ...specBranch } = intent;
    const problems = specBranchStartProblems(plan, specBranch);
    if (problems.length > 0) return { refused: problems.join("; ") };
    const defaultDoc = defaultPrDoc(view, intent.spec);
    if (defaultDoc?.number && defaultDoc.state !== "merged" && defaultDoc.state !== "closed")
      return { refused: `PR #${defaultDoc.number} is still open on ${defaultDoc.branch}` };
    const filed = defaultDoc?.number === undefined ? undefined : fileShippedPr(plan, readSpecPrDocs(view, spec), { ...defaultDoc, number: defaultDoc.number }, filing);
    if (typeof filed === "string") return { refused: filed };
    const doc = { ...notOpenedPrDoc(spec, DEFAULT_PR_GROUP), branch: deliveryBranch(spec, specBranch) };
    const docOp: RecordOp[] = defaultDoc && !filed && defaultDoc.branch === doc.branch ? [] : [
      { op: defaultDoc ? "replace" : "create", path: prDocPath(spec, DEFAULT_PR_GROUP), doc },
    ];
    const planVersion = filed?.moved.length ? { planVersion: plan.spec.planVersion + 1 } : {};
    return {
      ops: [{ op: "update", path: specDocPath(intent.spec), patch: { specBranch, ...(plan.spec.release && { release: null }), ...planVersion } }, ...(filed?.ops ?? []), ...docOp],
      message: `record: spec-branch ${intent.spec} from ${intent.cutFrom.slice(0, 7)}${filed?.line ?? ""}`,
    };
  };
}

// Phases read their stage from their group's PR, so the ones that shipped in the old PR keep it under a group of their own.
// The PR is filed even when none moves: its number then stays history, however often its branch is seen again.
function fileShippedPr(plan: JoinedPlan, docs: readonly PrDoc[], shipped: PrDoc & { number: number }, { stays, branch }: Filing): { ops: RecordOp[]; moved: string[]; line: string } | string {
  const spec = plan.spec.name;
  const { number } = shipped;
  const known = docs.find((doc) => isArchivedPr(doc) && doc.number === number && doc.mergedSha === shipped.mergedSha && doc.branch === shipped.branch);
  const group = known?.group ?? archiveGroup(number, [...docs.map((doc) => doc.group), ...plan.phases.map((phase) => phase.pr)]);
  if (!group) return `no free name to file PR #${number} under`;
  const moved = plan.phases.filter((phase) => phase.code && (phase.pr === undefined || stays?.(phase))).map((phase) => phase.id);
  const phases = moved.length ? ` (phase${moved.length > 1 ? "s" : ""} ${moved.join(", ")})` : "";
  return {
    ops: [
      ...moved.map((id): RecordOp => ({ op: "update", path: phaseDocPath(spec, id), patch: { pr: group } })),
      ...(known ? [] : [{ op: "create", path: prDocPath(spec, group), doc: { ...shipped, group, branch: branch ?? prBranch(spec, group) } } satisfies RecordOp]),
    ],
    moved,
    line: ` · #${number} filed under PR group ${group}${phases}`,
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
