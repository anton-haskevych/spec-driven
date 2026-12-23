import type { RecordOp } from "../../record/plan-writes";
import { RELEASE_LAYOUT } from "../../record/layout";
import type { RecordPlan } from "../../record/write";
import type { Attribution } from "../docs/branch-push";
import { notOpenedPrDoc, type PrDoc } from "../docs/pr-doc";
import { DEFAULT_PR_GROUP } from "../docs/default-pr-group";
import { guardProblem } from "../docs/release-checks";
import type { ReleaseRequest, SealedRelease } from "../docs/release-doc";
import { prDocPath, specDocPath } from "../kinds";
import { archiveGroup, isArchivedPr, readSpecPrDocs } from "../pr-sync";
import { readWritablePlan, type JoinedPlan } from "../state-source";

// None of these is a registered intent: a request that waits in a queue holds nobody, and a late one would hold again.

// Asking twice keeps the first request. A PR that was closed and given up is filed on the way.
export function askRelease(spec: string, request: Omit<ReleaseRequest, "finish" | "sealed" | "pr">): RecordPlan {
  return (view) => {
    const plan = readWritablePlan(view, spec);
    if (!plan) return { refused: `${spec} is not on the board` };
    if (plan.spec.release) return { unchanged: true };
    if (!plan.spec.specBranch) return { refused: `${spec} has no shared branch to ship` };
    const problem = guardProblem(plan.spec, { ...plan.spec, layout: RELEASE_LAYOUT });
    if (problem) return { refused: problem };
    const docs = readSpecPrDocs(view, spec);
    const current = docs.find(({ group }) => group === DEFAULT_PR_GROUP);
    const filed = current?.state === "closed" ? fileClosedPr(plan, docs, current) : [];
    if (typeof filed === "string") return { refused: filed };
    return { ops: [{ op: "update", path: specDocPath(spec), patch: { release: { ...request, finish: [] } } }, ...filed], message: `record: ${request.askedBy} asked to ship what is finished in ${spec}` };
  };
}

export function finishFirst(spec: string, id: string, phases: readonly string[]): RecordPlan {
  return changed(spec, id, (release) => release.sealed ? { refused: "the release is sealed" }
    : { patch: { release: { finish: phases } }, message: `phase ${phases.join(", ") || "none"} may go on before the release` });
}

// The spec's layout rises with it: a plugin that doesn't know the hold is refused from here on, not earlier, because a
// worker that is still running could no longer hand off.
export function sealRelease(spec: string, id: string, sealed: SealedRelease): RecordPlan {
  return changed(spec, id, (release, { spec: doc }) => {
    if (release.sealed) return { refused: "the release is sealed already" };
    if (doc.planVersion !== sealed.planVersion) return { refused: "the plan changed while it was checked" };
    const layout = Math.max(doc.layout, RELEASE_LAYOUT);
    const problem = guardProblem(doc, { ...doc, layout });
    return problem ? { refused: problem } : { patch: { layout, release: { sealed } }, message: `release sealed at ${sealed.head.slice(0, 7)}` };
  });
}

export function dropSeal(spec: string, id: string, head: string): RecordPlan {
  return changed(spec, id, ({ sealed, pr }) => {
    if (sealed?.head !== head) return { unchanged: true };
    return pr === undefined ? { patch: { release: { sealed: null } }, message: "release seal dropped" } : { refused: `PR #${pr} carries it` };
  });
}

export function savePrNumber(spec: string, id: string, pr: number): RecordPlan {
  return changed(spec, id, (release) => release.sealed ? { patch: { release: { pr } }, message: `release is PR #${pr}` } : { refused: "the release has no seal" });
}

// The request is over. `closed`: the PR it leaves behind, filed under its number so its branch can carry another one.
export function endRelease(spec: string, id: string, closed?: number): RecordPlan {
  return (view) => {
    const plan = readWritablePlan(view, spec);
    if (!plan) return { refused: `${spec} is not on the board` };
    if (plan.spec.release?.id !== id) return { unchanged: true };
    const docs = readSpecPrDocs(view, spec);
    const doc = docs.find(({ group, number }) => group === DEFAULT_PR_GROUP && number !== undefined && number === closed);
    const filed = doc ? fileClosedPr(plan, docs, doc) : [];
    if (typeof filed === "string") return { refused: filed };
    return { ops: [{ op: "update", path: specDocPath(spec), patch: { release: null } }, ...filed], message: `record: release of ${spec} ended${doc ? ` · #${closed} filed` : ""}` };
  };
}

export function attributeCommits(spec: string, cutFrom: string, commits: readonly string[], by: Attribution["by"]): RecordPlan {
  return (view) => {
    const plan = readWritablePlan(view, spec);
    const branch = plan?.spec.specBranch;
    if (branch?.cutFrom !== cutFrom) return { refused: `${spec}'s shared branch changed` };
    if (by !== "sitter" && !plan?.phases.some(({ id }) => id === by.phase)) return { refused: `${spec} has no phase ${by.phase}` };
    const kept = (branch.attributed ?? []).filter(({ commit }) => !commits.includes(commit));
    return { ops: [{ op: "update", path: specDocPath(spec), patch: { specBranch: { attributed: [...kept, ...commits.map((commit) => ({ commit, by }))] } } }],
      message: `record: ${commits.length} commit${commits.length === 1 ? "" : "s"} of ${spec}'s branch belong to ${by === "sitter" ? "its PR" : `phase ${by.phase}`}` };
  };
}

type Change = { patch: Record<string, unknown>; message: string } | { refused: string } | { unchanged: true };

// Only while it is still the same request: another machine can have ended it.
function changed(spec: string, id: string, change: (release: ReleaseRequest, plan: JoinedPlan) => Change): RecordPlan {
  return (view) => {
    const plan = readWritablePlan(view, spec);
    if (!plan) return { refused: `${spec} is not on the board` };
    if (plan.spec.release?.id !== id) return { refused: "the request ended or was made again" };
    const next = change(plan.spec.release, plan);
    return "patch" in next ? { ops: [{ op: "update", path: specDocPath(spec), patch: next.patch }], message: `record: ${spec} · ${next.message}` } : next;
  };
}

function fileClosedPr(plan: JoinedPlan, docs: readonly PrDoc[], closed: PrDoc): RecordOp[] | string {
  const { number, branch } = closed;
  if (number === undefined || closed.state !== "closed") return `PR #${number} is ${closed.state}, not closed`;
  const spec = plan.spec.name;
  const fresh: RecordOp = { op: "replace", path: prDocPath(spec, DEFAULT_PR_GROUP), doc: { ...notOpenedPrDoc(spec, DEFAULT_PR_GROUP), branch } };
  if (docs.some((doc) => isArchivedPr(doc) && doc.number === number)) return [fresh];
  const group = archiveGroup(number, [...docs.map((doc) => doc.group), ...plan.phases.map((phase) => phase.pr)]);
  return group ? [{ op: "create", path: prDocPath(spec, group), doc: { ...closed, group } }, fresh] : `no free name to file PR #${number} under`;
}
