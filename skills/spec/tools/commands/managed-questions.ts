import { existsSync, readdirSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isPhaseId } from "../context/request";
import { readTextIfExists } from "../core/files";
import { authorName, gitAt, runnerName, stateDir } from "../core/git";
import { recordPortsOf } from "../core/git-seams";
import { phaseInFlightFile } from "../core/in-flight";
import { openPark } from "../core/park";
import { isOffered, UNKNOWN } from "../core/people";
import { samePhase } from "../core/phase-title";
import type { Result } from "../core/result";
import { isoTimestamp } from "../core/schedule";
import { resolveSpec } from "../core/spec-folders";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, questionDocPath, questionsFolder, specDocPath, validateRecordDoc } from "../plan/kinds";
import { oneLine, openRecordPark } from "../plan/ops/phase-state";
import { readWritablePlan } from "../plan/state-source";
import { loadSettings } from "../playbook/settings";
import { questionsOn } from "../questions/on-phase";
import { answerPlan, askPlan, nextGateTask } from "../questions/plans";
import { aboutOf, type QuestionDoc } from "../questions/question-doc";
import { isPlainObject } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { recordLayout } from "../record/view";
import { writeRecord, type RecordPlan } from "../record/write";
import { boardWriter, type BoardSession } from "../sessions/board-writer";
import { sessionFactsOf, treeFolder } from "../sessions/facts";
import { readActor, type SessionActor } from "../sessions/session-doc";
import { withStamp } from "../sessions/stamp";
import type { FieldWriteDeps, FieldWritten } from "./spec-field-write";

interface Target {
  generation: string;
  spec: string;
  phase: string;
  specVersion: string;
  phaseVersion: string;
}

type Ask = Target & { action: "ask" | "park"; question: string; recommend?: string };
type Answer = Target & { action: "answer" | "unpark"; id: string; questionVersion: string };
export type QuestionRequest = Ask | Answer;

export interface ConfirmedAnswer {
  target: Answer;
  actor: SessionActor;
  by: string;
  kind: "reply" | "approval";
  text: string;
}

export interface QuestionDeps extends FieldWriteDeps {
  boardSession: BoardSession;
  readConfirmedAnswer?(): Promise<Result<ConfirmedAnswer>>;
}

type Written = Extract<FieldWritten, { kind: "landed" | "unchanged" }>;

function validRequest(request: QuestionRequest): boolean {
  const keys = ["generation", "spec", "phase", "specVersion", "phaseVersion", "action"];
  const text = (value: string) => typeof value === "string" && !!value.trim();
  const { generation, spec, phase, specVersion, phaseVersion } = request;
  if (![generation, spec, phase, specVersion, phaseVersion].every(text) || !isPhaseId(phase)) return false;
  switch (request.action) {
    case "ask":
    case "park":
      if (!text(request.question) || (request.recommend !== undefined && !text(request.recommend))) return false;
      keys.push("question", "recommend");
      break;
    case "answer":
    case "unpark":
      if (!text(request.id) || !text(request.questionVersion)) return false;
      keys.push("id", "questionVersion");
      break;
    default: return false;
  }
  return Object.keys(request).every((key) => keys.includes(key));
}

async function confirmedDecision(request: QuestionRequest, deps: QuestionDeps, actor: SessionActor, by: string): Promise<Result<ConfirmedAnswer | undefined>> {
  if (request.action === "ask" || request.action === "park") return { ok: true, value: undefined };
  try {
    const confirmed = await deps.readConfirmedAnswer?.();
    if (!confirmed?.ok) return { ok: false, reason: "missing confirmed user answer" };
    const decision = structuredClone(confirmed.value);
    if (!isDeepStrictEqual(decision.target, request) || !isDeepStrictEqual(decision.actor, actor) || decision.by !== by
      || typeof decision.text !== "string" || !decision.text || oneLine(decision.text) !== decision.text) {
      return { ok: false, reason: "answer does not match this session, author or question" };
    }
    return { ok: true, value: decision };
  } catch {
    return { ok: false, reason: "cannot verify user answer" };
  }
}

function matchesTask(phase: PhaseDoc, question: QuestionDoc, decision: ConfirmedAnswer): boolean {
  const task = aboutOf(question.about)?.task;
  if (question.kind === "gate") return decision.kind === "approval" && !!task && task === nextGateTask(phase);
  return decision.kind === "reply" && (!task || phase.tasks.some((entry) => entry.id === task));
}

function questionPlan(request: QuestionRequest, actor: SessionActor, by: string, at: string, decision?: ConfirmedAnswer): RecordPlan {
  const { spec, phase } = request;
  return (view) => {
    const plan = readWritablePlan(view, spec);
    if (recordLayout(view) !== RECORD_LAYOUT || plan?.spec.layout !== RECORD_LAYOUT) {
      return { refused: "questions require a complete joined plan on the current board layout" };
    }
    if (!isOffered(plan.spec.owner, by)) return { refused: "spec assigned to someone else" };
    const phases = plan.phases.filter((p) => samePhase(p.id, phase));
    const current = phases[0];
    if (!current || phases.length !== 1 || current.id !== phase || view.version(specDocPath(spec)) !== request.specVersion
      || view.version(phaseDocPath(spec, phase)) !== request.phaseVersion) return { refused: "spec or phase changed" };

    const files = view.paths().filter((path) => path.startsWith(questionsFolder(spec)));
    const open = questionsOn(plan, phase).filter((doc) => !doc.answer);
    if (files.length !== (plan.questions?.length ?? 0) || open.length > 1 || openRecordPark(current)) {
      return { refused: "unreadable or competing questions, reconcile the park first" };
    }
    if (request.action === "ask" || request.action === "park") {
      const result = askPlan({ spec, phase, question: request.question, recommend: request.recommend, by: actor.ref.id, at })(view);
      if (!("ops" in result)) return result;
      const [op] = result.ops;
      if (op?.op !== "create" || !isPlainObject(op.doc)) return { refused: "unexpected question edit" };
      op.doc = { ...op.doc, askedBySession: actor };
      return result;
    }
    const question = open[0];
    if (!decision || !question || question.id !== decision.target.id
      || view.version(questionDocPath(spec, question.id)) !== decision.target.questionVersion) {
      return { refused: "open question changed, confirm the current question" };
    }
    const raw = view.doc(questionDocPath(spec, question.id));
    if (!isPlainObject(raw) || ("askedBySession" in raw && readActor(raw.askedBySession)?.ref.id !== question.askedBy)) {
      return { refused: "conflicting question attribution" };
    }
    if (!matchesTask(current, question, decision)) {
      return { refused: "confirmation does not match the question or its current gate task" };
    }
    const result = answerPlan({ spec, id: question.id, ifVersion: decision.target.questionVersion, text: decision.text, by, at })(view);
    if (!("ops" in result)) return result;
    const [op] = result.ops;
    if (op?.op !== "update" || !isPlainObject(op.patch.answer)) return { refused: "unexpected answer edit" };
    op.patch.answer = { ...op.patch.answer, actor, ...(decision.kind === "approval" && { approvedVersion: decision.target.questionVersion }) };
    return result;
  };
}

export async function writeManagedQuestion(dir: string, input: QuestionRequest, deps: QuestionDeps): Promise<Result<Written>> {
  const request = structuredClone(input);
  const { boardSession } = deps;
  if (!boardSession || !validRequest(request)) return { ok: false, reason: "invalid managed question request" };
  const initial = boardWriter(deps);
  if (!initial.ref) return { ok: false, reason: initial.problem ?? "missing question writer" };
  const actor = { ref: structuredClone(initial.ref), host: hostname() };
  const git = gitAt(dir, deps.runner);
  const who = runnerName(git);
  if (!who.ok || who.value === UNKNOWN) return { ok: false, reason: "missing question author" };
  const by = who.value;
  const facts = sessionFactsOf(git, actor.ref, treeFolder(git, dir), actor.host);
  if (!facts?.branch || facts.who !== by) return { ok: false, reason: "cannot verify question checkout" };
  const verifyLease = (): Result<true> => {
    if (deps.boardSession !== boardSession) return { ok: false, reason: "board session changed" };
    const branch = git.out(["branch", "--show-current"]);
    const user = runnerName(git);
    if (!branch.ok || branch.value !== facts.branch || !user.ok || user.value !== by || authorName(git) !== by) {
      return { ok: false, reason: "question checkout or author changed" };
    }
    const queue = stateDir(git, "outbox");
    if (!queue.ok || (existsSync(queue.value) && readdirSync(queue.value).length)) {
      return { ok: false, reason: "reconcile pending board changes before questions" };
    }
    const spec = resolveSpec(dir, request.spec);
    if (!loadSettings(dir).board.record || typeof spec === "string"
      || openPark(readTextIfExists(join(spec.dir, phaseInFlightFile(request.phase))) ?? "")) {
      return { ok: false, reason: "board unavailable or phase already parked in files" };
    }
    const writer = boardWriter(deps);
    if (!writer.ref || !isDeepStrictEqual(writer.ref, actor.ref)) return { ok: false, reason: writer.problem ?? "question writer changed" };
    return { ok: true, value: true };
  };
  const decision = await confirmedDecision(request, deps, actor, by);
  if (!decision.ok) return decision;
  const ready = verifyLease();
  if (!ready.ok) return ready;
  const ports = recordPortsOf(git, deps);
  if (!ports) return { ok: false, reason: "questions require origin" };
  const now = deps.now();
  const plan = withStamp(questionPlan(request, actor, by, isoTimestamp(now), decision.value), () => facts, now);
  const written = await writeRecord(ports.port, plan, { boardSession: { ...boardSession, verifyLease }, validate: validateRecordDoc });
  switch (written.kind) {
    case "landed":
    case "unchanged": {
      const held = verifyLease();
      if (!held.ok) return written.kind === "landed" ? { ok: false, reason: "question landed at " + written.tip + ", reconcile. " + held.reason } : held;
      return { ok: true, value: written.kind === "landed" ? { kind: "landed", sha: written.tip, notes: [] } : { kind: "unchanged", notes: [] } };
    }
    case "offline": return { ok: false, reason: "question unconfirmed, verify origin before retrying" };
    case "conflict": return { ok: false, reason: written.path + " changed" };
    case "invalid": return { ok: false, reason: written.problems.join(", ") };
    default: return { ok: false, reason: written.reason };
  }
}
