import { isDeepStrictEqual } from "node:util";
import { isGateItem } from "../core/gate";
import { allTasksDone, countTasks } from "../core/phase-entry";
import { isCalendarDay, isoDay } from "../core/schedule";
import type { Result } from "../core/result";
import { checkEvidence } from "../phases/tick";
import type { PhaseDoc, Task } from "../plan/docs/phase-doc";
import { prGroupOf, readPrDoc } from "../plan/docs/pr-doc";
import { specPlanProblems } from "../plan/docs/spec-plan";
import { phaseDocPath, prDocPath, questionsFolder } from "../plan/kinds";
import { deployedEdit, openRecordPark } from "../plan/ops/phase-state";
import { joinedSpecState, type JoinedPlan } from "../plan/state-source";
import { loadSettings } from "../playbook/settings";
import { approvalEvidence, approvalOf } from "../questions/gate";
import { openQuestionOn, questionsOn } from "../questions/on-phase";
import { aboutPhase } from "../questions/question-doc";
import { readySet } from "../ready/ready-set";
import type { RecordView } from "../record/view";
import { withProgressClaim, type ProgressContext, type ProgressDeps, type ProgressTarget } from "./managed-progress";

type Verify = { action: "verify-phase" };
type Deployed = { action: "deployed"; day: string };
export type CompletionRequest = ProgressTarget & { recordHead: string } & (Verify | Deployed);

type Scope = Pick<CompletionRequest, "spec" | "phase" | "phaseVersion" | "recordHead">
  & { day: string; originKey: string; claimSha: string; head: string };
type Receipt = { scope: Scope } & (
  | { kind: "user-confirmed"; by: string }
  | { kind: "deploy-gate-passed"; gate: string; pr: number; mergedSha: string }
);

export type ConfirmDeployment = (scope: Readonly<Scope>) => Result<Receipt>;
type Deps = ProgressDeps & { confirmDeployment?: ConfirmDeployment };

function gate(task: Task): boolean {
  return !!task.gate || isGateItem(task.text);
}

function approved(plan: JoinedPlan, phase: PhaseDoc, task: Task): boolean {
  const about = aboutPhase(plan.spec.name, phase.id, task.id);
  const questions = questionsOn(plan, phase.id).filter((q) => q.kind === "gate" && q.about === about);
  const approval = approvalOf(plan, phase.id, task.id);
  if (questions.length !== 1 || !approval?.answer || !Number.isFinite(Date.parse(approval.answer.at))) return false;
  const legacyTick = task.evidence === approval.answer.text && !checkEvidence({ id: phase.id, code: false }, task.text, task.evidence);
  return task.evidence === approvalEvidence(approval) || legacyTick;
}

function codeEvidence(ctx: ProgressContext, task: Task): boolean {
  const match = /^([a-f0-9]{40})(?: on origin\/(\S+)(?: · .+)?)?$/.exec(task.evidence ?? "");
  const commit = match?.[1];
  if (!commit || (match?.[2] && match[2] !== ctx.branch)) return false;
  ctx.verifyCode = true;
  return commit === ctx.head || ctx.git.run(["--no-replace-objects", "merge-base", "--is-ancestor", commit, ctx.head]).code === 0;
}

function incomplete(ctx: ProgressContext, plan: JoinedPlan, phase: PhaseDoc, view: RecordView): string | undefined {
  const { spec } = plan;
  const problem = specPlanProblems(spec, plan.phases)[0];
  if (problem) return problem;
  if (spec.stale || spec.dropped || ctx.inputs.plans.pending || ctx.inputs.counts.duplicates.includes(spec.name)) {
    return "spec unavailable or pending board changes";
  }
  const paths = view.paths().filter((path) => path.startsWith(questionsFolder(spec.name)));
  if (paths.length !== (plan.questions?.length ?? 0)) return "unreadable phase questions";
  if (openRecordPark(phase) || openQuestionOn(plan, phase.id)) return "answer the open phase question first";
  if (!allTasksDone(countTasks(phase.tasks))) return "every task must be ticked before phase verification";
  if (phase.gate && !phase.tasks.some(gate)) return "missing gate task";
  for (const task of phase.tasks) {
    if (task.unpushed || !task.evidence) return "missing or unpublished evidence for " + task.id;
    if (gate(task)) {
      if (!approved(plan, phase, task)) return "missing or conflicting gate approval for " + task.id;
    } else if (phase.code ? !codeEvidence(ctx, task) : checkEvidence(phase, task.text, task.evidence)) {
      return "unverified task evidence for " + task.id;
    }
  }
  const state = joinedSpecState({ name: spec.name, dir: ctx.inputs.currentPath }, () => undefined, plan);
  for (const [index, row] of state.phases.entries()) {
    const doc = plan.phases[index];
    row.done = !!doc && row.id !== phase.id && allTasksDone(countTasks(doc.tasks)) && !doc.tasks.some((t) => t.unpushed);
  }
  return readySet(state, ctx.inputs.nodes).waiting.find((row) => row.phase.id === phase.id)?.reasons.join(", ");
}

function confirmed(ctx: ProgressContext, request: CompletionRequest & Deployed, phase: PhaseDoc, view: RecordView, read?: ConfirmDeployment): boolean {
  const { spec, phaseVersion, recordHead, day, expected } = request;
  const { originKey, remote } = expected;
  if (!originKey || !remote || !read) return false;
  const scope = { spec, phase: phase.id, phaseVersion, recordHead, day, originKey, claimSha: remote.sha, head: ctx.head };
  const receipt = read({ ...scope });
  if (!receipt.ok || !isDeepStrictEqual(receipt.value.scope, scope)) return false;
  const proof = receipt.value;
  if (proof.kind === "user-confirmed") return typeof proof.by === "string" && !!proof.by.trim();
  if (proof.kind !== "deploy-gate-passed" || !phase.code || !proof.gate || proof.gate !== loadSettings(ctx.inputs.currentPath).deploy?.gate) return false;
  const group = prGroupOf(phase);
  const pr = readPrDoc(view.doc(prDocPath(spec, group))).doc;
  return pr?.group === group && pr.branch === ctx.branch && pr.state === "merged" && pr.number === proof.pr && pr.headRefOid === ctx.head
    && !!pr.mergedSha && /^[0-9a-f]{40}$/.test(pr.mergedSha) && pr.mergedSha === proof.mergedSha;
}

export async function writeManagedCompletion(dir: string, request: CompletionRequest, deps: Deps) {
  const fields = ["action", "generation", "spec", "phase", "phaseVersion", "recordHead", "expected"];
  if (request.action === "deployed") fields.push("day");
  if ((request.action !== "verify-phase" && request.action !== "deployed")
    || Object.keys(request).some((key) => !fields.includes(key))) {
    return { ok: false, reason: "unsupported completion request" } as const;
  }
  const result = await withProgressClaim(dir, request, deps, (ctx, plan, phase, view) => {
    const { record } = ctx.inputs.plans;
    if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at" || record.view.tip.sha !== request.recordHead
      || view.tip.kind !== "at" || view.tip.sha !== request.recordHead) return { refused: "live board changed, reread phase evidence" };
    const problem = incomplete(ctx, plan, phase, view);
    if (problem) return { refused: problem };
    if (request.action === "verify-phase") return { unchanged: true };
    const { spec, day } = request;
    if (typeof day !== "string" || !isCalendarDay(day) || day > isoDay(new Date(ctx.at))) return { refused: "invalid deployment day" };
    if (phase.deployed && phase.deployed !== day) return { refused: "conflicting deployment day" };
    const edit = deployedEdit({ spec, phase: phase.id, day })(phase);
    if ("refused" in edit) return edit;
    if ("unchanged" in edit) return { unchanged: true };
    if (!confirmed(ctx, request, phase, view, deps.confirmDeployment)) return { refused: "verified deployment confirmation required" };
    const path = phaseDocPath(spec, phase.id);
    return { ops: [{ op: "update", path, patch: { deployed: edit.phase.deployed } }], message: "record: deployed " + spec + " " + phase.id };
  });
  if (result.ok) result.value.notes.push("Phase " + request.phase + (request.action === "deployed" ? " marked deployed " + request.day : " complete"));
  return result;
}
