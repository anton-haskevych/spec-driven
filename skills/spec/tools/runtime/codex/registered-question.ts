import { join } from "node:path";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { fullCommit } from "../../core/commit";
import { isGateItem } from "../../core/gate";
import { readTextIfExists } from "../../core/files";
import type { Git } from "../../core/git";
import { phaseInFlightFile } from "../../core/in-flight";
import { openPark } from "../../core/park";
import { isOffered } from "../../core/people";
import { resolveSpec } from "../../core/spec-folders";
import { SPEC_NAME } from "../../launch/title";
import { phaseDocPath, questionDocPath, questionsFolder, specDocPath } from "../../plan/kinds";
import { openRecordPark } from "../../plan/ops/phase-state";
import { readWritablePlan } from "../../plan/state-source";
import { loadSettings } from "../../playbook/settings";
import { questionsOn } from "../../questions/on-phase";
import { aboutOf } from "../../questions/question-doc";
import { isPlainObject } from "../../record/document";
import { RECORD_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, recordLayout, type RecordView } from "../../record/view";
import { treeFolder } from "../../sessions/facts";
import { readActor, readSessionDoc, sameActor, sessionDocPath } from "../../sessions/session-doc";
import { clearQueue } from "./field-request-guard";
import { questionId, type IdSelector } from "./question-selector";
import type { BoardScope } from "./paired-board";

export { questionId };

type QuestionWriter = Pick<BoardScope, "own" | "holder" | "cwd" | "common"> & { git: Git; branch: string; generation: string };

export type QuestionSelector = { spec: string; phase: string } | ({ spec: string } & IdSelector);

export function questionPlanAt(view: RecordView, spec: string) {
  if (!SPEC_NAME.test(spec) || recordLayout(view) !== RECORD_LAYOUT) return;
  const plan = readWritablePlan(view, spec);
  if (!plan || plan.spec.layout !== RECORD_LAYOUT) return;
  const questions = plan.questions ?? [];
  if (view.paths().filter(path => path.startsWith(questionsFolder(spec))).length !== questions.length) return;
  for (const doc of questions) {
    const path = questionDocPath(spec, doc.id);
    const raw = view.doc(path);
    const about = aboutOf(doc.about);
    if (!questionId(doc.id) || !fullCommit(view.version(path) ?? "") || !isPlainObject(raw)
      || (about && about.spec !== spec)) return;
    if ("askedBySession" in raw && readActor(raw.askedBySession)?.ref.id !== doc.askedBy) return;
    if (isPlainObject(raw.answer) && "actor" in raw.answer && !readActor(raw.answer.actor)) return;
  }
  return plan;
}

export function selectQuestion(view: RecordView, input: QuestionSelector, generation: string) {
  const { spec } = input;
  const plan = questionPlanAt(view, spec);
  if (!plan) return;
  const byId = "id" in input;
  const selected = byId ? plan.questions?.find(doc => doc.id === input.id) : undefined;
  const phase = byId ? selected && aboutOf(selected.about)?.phase : input.phase;
  if (!phase || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase) return;
  const current = plan.phases.find(p => p.id === phase);
  const specVersion = view.version(specDocPath(spec));
  const phaseVersion = view.version(phaseDocPath(spec, phase));
  if (!specVersion || !phaseVersion || !current || openRecordPark(current)) return;
  const target = { generation, spec, phase, specVersion, phaseVersion };
  const open = questionsOn(plan, phase).filter(doc => !doc.answer);
  if (open.length > 1) return;
  const [doc] = open;
  if (byId && (!doc || doc.id !== input.id || doc.kind !== "question")) return;
  const taskId = doc && aboutOf(doc.about)?.task;
  if (taskId) {
    const task = current.tasks.find(t => t.id === taskId);
    if (!task || (doc?.kind === "question" && (task.gate || isGateItem(task.text)))) return;
  }
  const questionVersion = doc && view.version(questionDocPath(spec, doc.id));
  if (byId && input.ifVersion !== undefined && input.ifVersion !== questionVersion) return;
  const answer = doc && questionVersion ? { ...target, id: doc.id, questionVersion } : undefined;
  return { plan, current, target, open, answer };
}

export function registeredQuestion(writer: QuestionWriter, input: QuestionSelector) {
  const { git, cwd, holder, common } = writer;
  const { spec } = input;
  if (!SPEC_NAME.test(spec) || !clearQueue(common) || !loadSettings(cwd).board.record) return;
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string") return;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") return;
  const opened = openRecordView(port, tip);
  if (!opened.ok) return;
  const view = opened.value;
  const selected = selectQuestion(view, input, writer.generation);
  if (!selected || !isOffered(selected.plan.spec.owner, holder.user)
    || openPark(readTextIfExists(join(folder.dir, phaseInFlightFile(selected.target.phase))) ?? "")) return;
  const actor = { ref: writer.own, host: holder.host };
  const session = readSessionDoc(view.doc(sessionDocPath(actor.ref))).doc;
  if (!session || !sameActor(session, actor) || session.who !== holder.user || session.spec !== spec || session.mode !== "execute"
    || session.tree !== treeFolder(git, cwd) || "refs/heads/" + session.branch !== writer.branch
    || session.planVersion !== selected.plan.spec.planVersion) return;
  return { ...selected, view, port, tip, actor };
}
