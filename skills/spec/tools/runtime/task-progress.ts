import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { PhaseDoc, Task } from "../plan/docs/phase-doc";
import { phaseDocPath, questionDocPath } from "../plan/kinds";
import { closeTask } from "../plan/ops/tick";
import { readWritablePlan, type JoinedPlan } from "../plan/state-source";
import { recordedGateApproval } from "../questions/decision";
import { approvalOf } from "../questions/gate";
import { blobVersion, isPlainObject, serializeDoc } from "../record/document";
import type { RecordView } from "../record/view";
import { readSessionDoc, sessionDocPath, type SessionActor } from "../sessions/session-doc";

type Editor = { actor: SessionActor; cwd: string };

function exactCompletion(before: Task, after: Task, { actor, cwd }: Editor, evidence: string) {
  if (before.done || !evidence || !after.doneAt || !Number.isFinite(Date.parse(after.doneAt))) return false;
  return isDeepStrictEqual(after, closeTask(before, { actor, session: actor.ref.id, tree: basename(cwd), at: after.doneAt, evidence }));
}

export function pickupPhase(initial: JoinedPlan | undefined, plan: JoinedPlan, row: PhaseDoc, editor: Editor) {
  const before = initial?.phases.find(p => p.id === row.id);
  if (!before || !isDeepStrictEqual(initial?.spec, plan.spec) || before.tasks.length !== row.tasks.length
    || !isDeepStrictEqual({ ...row, tasks: before.tasks, handoff: before.handoff }, { ...before, handoff: before.handoff })) return;
  for (const [index, prior] of before.tasks.entries()) {
    const task = row.tasks[index];
    if (!task || (!isDeepStrictEqual(task, prior) && !exactCompletion(prior, task, editor, task.evidence ?? ""))) return;
  }
  return before;
}

export function verifiedTick(before: RecordView, after: RecordView, target: { spec: string; phase: string; task: string },
  editor: Editor & { evidence: string }) {
  const { spec, phase, task } = target;
  const stamp = sessionDocPath(editor.actor.ref);
  const path = phaseDocPath(spec, phase);
  const plan = readWritablePlan(before, spec);
  const row = plan?.phases.find(p => p.id === phase);
  const updated = readWritablePlan(after, spec)?.phases.find(p => p.id === phase);
  const original = row?.tasks.find(t => t.id === task);
  const done = updated?.tasks.find(t => t.id === task);
  if (!plan || !row || !updated || !original || !done || !exactCompletion(original, done, editor, editor.evidence)
    || readSessionDoc(after.doc(stamp)).doc?.planVersion !== plan.spec.planVersion
    || !isDeepStrictEqual(before.paths(), after.paths())
    || before.paths().some(p => p !== stamp && p !== path && before.version(p) !== after.version(p))) return;
  const tasks = row.tasks.map(t => t === original ? done : t);
  if (isDeepStrictEqual(updated, { ...row, tasks })) return updated;
}

export function taskApproval(view: RecordView, plan: JoinedPlan, phase: string, task: string) {
  const gate = approvalOf(plan, phase, task);
  if (!gate?.answer || !Number.isFinite(Date.parse(gate.answer.at))
    || plan.questions?.filter(q => q.kind === "gate" && q.about === gate.about).length !== 1) return;
  const raw = view.doc(questionDocPath(plan.spec.name, gate.id));
  if (!isPlainObject(raw) || !isPlainObject(raw.answer)) return;
  const { answer, ...original } = raw;
  if (answer.approvedVersion !== undefined
    && !recordedGateApproval(gate.answer.text, blobVersion(serializeDoc(original)), answer.approvedVersion)) return;
  return gate;
}
