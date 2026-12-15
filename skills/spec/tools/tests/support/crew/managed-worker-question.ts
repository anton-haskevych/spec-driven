import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../core/frontmatter";
import { isGateItem } from "../../../core/gate";
import { isOffered } from "../../../core/people";
import { LOCAL_CODEX } from "../../../hooks/codex-scope";
import { phaseDocPath, questionDocPath, specDocPath } from "../../../plan/kinds";
import { oneLine, openRecordPark } from "../../../plan/ops/phase-state";
import { recordedGateApproval } from "../../../questions/decision";
import type { QuestionRow } from "../../../questions/list";
import { questionsOn } from "../../../questions/on-phase";
import { nextGateTask } from "../../../questions/plans";
import { aboutOf } from "../../../questions/question-doc";
import { blobVersion, serializeDoc } from "../../../record/document";
import { RECORD_LAYOUT } from "../../../record/layout";
import { recordLayout } from "../../../record/view";
import { sameSession, sameSource } from "../../../runtime/identity";
import { CLAUDE_CODE_SOURCE, readActor, readSessionDoc, sameActor, sessionDocPath, type SessionActor } from "../../../sessions/session-doc";
import type { ManagedWorldSample } from "./managed-world";
import type { WorkerHandle } from "../../../crew/worker-ownership";

type Target = Pick<QuestionRow, "spec" | "id" | "kind" | "question" | "version"> & { phase: string; task?: string };
type Preview =
  | { host: "codex"; request: readonly ["answer" | "unpark", string, string] }
  | { host: "claude"; request: { action: "answer"; spec: string; phase: string } };
export type WorkerQuestion = Target & { preview?: Preview & { binding: string } };
export type QuestionCandidate = {
  actor: SessionActor; cwd: string; specVersion: string; phaseVersion: string; question: Target;
  registration?: { branch: string; head?: string; controller: ManagedWorldSample["current"]["owner"]; preview: Preview };
};

function registration(sample: ManagedWorldSample, actor: SessionActor, cwd: string, question: Target) {
  const { inputs, current } = sample;
  const { spec, phase, kind } = question;
  const { record } = inputs.plans;
  if (record.kind !== "read" || !record.live || recordLayout(record.view) !== RECORD_LAYOUT) return;
  const plan = inputs.plans.joined(spec);
  const selected = plan?.phases.find(p => p.id === phase);
  if (!selected || plan?.spec.layout !== RECORD_LAYOUT || openRecordPark(selected)) return;
  const session = readSessionDoc(record.view.doc(sessionDocPath(actor.ref))).doc;
  const trees = inputs.worktrees.filter(tree => tree.path === cwd);
  const tree = trees[0];
  if (!session || !sameActor(actor, session) || session.who !== current.owner.user
    || session.mode !== "execute" || session.spec !== spec || session.planVersion !== plan.spec.planVersion
    || session.tree !== basename(cwd) || trees.length !== 1 || !tree?.branch || tree.branch !== session.branch
    || tree.locked || tree.detached || tree.prunable) return;
  const gate = nextGateTask(selected);
  if (kind === "gate" ? !gate || gate !== question.task : !!gate) return;
  const task = selected.tasks.find(item => item.id === question.task);
  if (kind === "question" && question.task && (!task || task.done || task.gate || isGateItem(task.text))) return;
  const scope = { branch: tree.branch, head: tree.head, controller: current.owner };
  if (sameSource(actor.ref.source, LOCAL_CODEX)) {
    return { ...scope, preview: { host: "codex", request: [kind === "gate" ? "unpark" : "answer", spec, phase] } } as const;
  }
  if (sameSource(actor.ref.source, CLAUDE_CODE_SOURCE) && kind === "question") {
    return { ...scope, preview: { host: "claude", request: { action: "answer", spec, phase } } } as const;
  }
}

export function pendingDecisions(sample: ManagedWorldSample | undefined, rows: readonly QuestionRow[]) {
  const pending: QuestionCandidate[] = [];
  if (!sample || !rows.length) return pending;
  const { inputs: { plans, snapshot }, current } = sample;
  const { record } = plans;
  if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at" || plans.pending) return pending;
  for (const row of rows) {
    const { spec, id, kind, question, version } = row;
    const target = aboutOf(row.about);
    const path = questionDocPath(spec, id);
    if (!target || target.spec !== spec || row.answer !== undefined || !version || record.view.version(path) !== version
      || question !== oneLine(question)) continue;
    const plan = plans.joined(spec);
    const phase = plan?.phases.find(p => p.id === target.phase);
    const specVersion = record.view.version(specDocPath(spec));
    const phaseVersion = record.view.version(phaseDocPath(spec, target.phase));
    if (!plan || !phase || !specVersion || !phaseVersion || phase.deployed || !phase.tasks.some(t => !t.done)
      || !isOffered(plan.spec.owner, current.runner)
      || (kind === "gate" && (!target.task || nextGateTask(phase) !== target.task))) continue;
    const open = questionsOn(plan, target.phase).filter(q => !q.answer);
    if (open.length !== 1 || !isDeepStrictEqual(row, { ...open[0], spec, version })) continue;
    const raw = record.view.doc(path);
    const actor = isRecord(raw) && readActor(raw.askedBySession);
    if (!actor || actor.ref.id !== row.askedBy) continue;
    const session = snapshot.sessions.find(s => sameSession(s.ref, actor.ref));
    if (!session || session.parent || session.continuation || (session.status !== "idle" && !session.attention)) continue;
    const prompt = { ...target, id, kind, question, version };
    const route = blobVersion(serializeDoc(raw)) === version && registration(sample, actor, session.cwd, prompt);
    pending.push({ actor, cwd: session.cwd, specVersion, phaseVersion, question: prompt, ...(route && { registration: route }) });
  }
  return pending;
}

export function decisionFor(handle: WorkerHandle, candidates: readonly QuestionCandidate[]): WorkerQuestion | undefined {
  const { reservation, session } = handle;
  const { target, machine, cwd } = reservation;
  if (target.kind !== "execute") return;
  const matches = candidates.filter(row => row.question.spec === target.spec && row.question.phase === target.id
    && row.cwd === cwd && sameActor(row.actor, { ref: session, host: machine }));
  if (matches.length !== 1) return;
  const match = matches[0]!;
  if (!match.registration) return match.question;
  const binding = Bun.CryptoHasher.hash("sha256", JSON.stringify([handle, match]), "hex");
  return { ...match.question, preview: { ...match.registration.preview, binding } };
}

export function recordedAnswer(sample: ManagedWorldSample, handle: WorkerHandle, question: WorkerQuestion) {
  const { preview, ...original } = question;
  const { spec, phase, id, version } = original;
  const { plans, snapshot } = sample.inputs;
  const { record } = plans;
  const plan = plans.joined(spec);
  if (!preview || record.kind !== "read" || record.view.tip.kind !== "at" || plans.pending || !plan
    || !isOffered(plan.spec.owner, sample.current.runner) || questionsOn(plan, phase).some(q => !q.answer)) return;
  const path = questionDocPath(spec, id);
  const raw = record.view.doc(path);
  if (!isRecord(raw) || !isRecord(raw.answer)) return;
  const { answer, ...before } = raw;
  const actor = readActor(raw.askedBySession);
  const by = readActor(answer.actor);
  const doc = questionsOn(plan, phase).find(q => q.id === id);
  if (!actor || !by || !sameActor(actor, by) || answer.by !== handle.reservation.user || !doc?.answer
    || doc.askedBy !== actor.ref.id || doc.kind !== question.kind || doc.question !== question.question
    || aboutOf(doc.about)?.task !== question.task
    || (doc.kind === "gate" && !recordedGateApproval(doc.answer.text, version, answer.approvedVersion))
    || blobVersion(serializeDoc(before)) !== version) return;
  const session = snapshot.sessions.find(s => sameSession(s.ref, actor.ref));
  const specVersion = record.view.version(specDocPath(spec));
  const phaseVersion = record.view.version(phaseDocPath(spec, phase));
  if (!session || session.parent || session.continuation || !specVersion || !phaseVersion) return;
  const route = registration(sample, actor, session.cwd, original);
  if (!route || !isDeepStrictEqual(decisionFor(handle, [{ actor, cwd: session.cwd, specVersion, phaseVersion,
    question: original, registration: route }]), question)) return;
  return record.view.version(path);
}
