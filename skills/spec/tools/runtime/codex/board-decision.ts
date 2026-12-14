import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { removeIfUnchanged } from "../../claims/atomic-file";
import type { ConfirmedAnswer } from "../../commands/managed-questions";
import { isPhaseId } from "../../context/request";
import { fullCommit } from "../../core/commit";
import type { Env } from "../../core/env";
import { isRecord } from "../../core/frontmatter";
import type { FileChange, Tip } from "../../core/land-on-ref";
import { UNKNOWN } from "../../core/people";
import type { Result } from "../../core/result";
import { allowedStatuses } from "../../core/taxonomy";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { checkoutPath, terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { readPhaseDoc } from "../../plan/docs/phase-doc";
import { validateRecordDoc } from "../../plan/kinds";
import { decisionText } from "../../questions/decision";
import { nextGateTask } from "../../questions/plans";
import { aboutOf, readQuestionDoc } from "../../questions/question-doc";
import { blobVersion, parseDoc } from "../../record/document";
import { flushOutbox, listOutbox, OUTBOX_LOCK, outboxDir, sendIntent, UNREADABLE } from "../../record/outbox";
import type { RecordPort } from "../../record/ref";
import { approvedRecordPort, reconcileAttempt, sameReceipt, soleReceipt, type ReceiptSnapshot } from "../../record/replay";
import { openRecordView } from "../../record/view";
import { writeRecord } from "../../record/write";
import { boardWriter, type BoardSession } from "../../sessions/board-writer";
import { sameActor } from "../../sessions/session-doc";
import { canStamp, type SessionFacts } from "../../sessions/stamp";
import { sameSession, sessionKey } from "../identity";
import { GENERATION } from "../writer-contract";
import { clearQueue } from "./field-request-guard";
import { observedWriter, type InstalledSelection, type InstalledSelectionDeps } from "./installed-selection";
import { prepareBoardChange, type BoardChange } from "./phase-structure";
import { checkReceipts, type BoardReply, type PlanningReads } from "./planning-decisions-native";
import { decisionRequest, type IdSelector } from "./question-selector";
import { selectedSkill } from "./writer-selection";

export interface BoardDecisionScope extends Pick<ConfirmedAnswer, "actor" | "by" | "target"> {
  projectDir: string;
  questionTurn: string;
  selector?: IdSelector;
  opening?: "ask" | "park";
  questionBlob: string;
  phaseBlob: string;
}

type Prompt = { question: string; kind: ConfirmedAnswer["kind"]; binding: string; request: string };

const changed = { ok: false, reason: "Cannot verify the current board question and user reply. Leave it open." } as const;

function token(text: string) {
  return typeof text === "string" && terminalWord(text) && text.trim() === text;
}

function validScope({ actor, by, projectDir, target, questionTurn, phaseBlob, questionBlob }: BoardDecisionScope) {
  const { action, generation, spec, phase, specVersion, phaseVersion, id, questionVersion } = target;
  return isDeepStrictEqual(target, { action, generation, spec, phase, specVersion, phaseVersion, id, questionVersion })
    && (action === "answer" || action === "unpark") && checkoutPath(projectDir)
    && isDeepStrictEqual(actor, { ref: { source: LOCAL_CODEX, id: actor.ref.id }, host: hostname() }) && by !== UNKNOWN
    && [actor.ref.id, by, questionTurn, generation, spec, phase, id, specVersion].every(token)
    && SPEC_NAME.test(spec) && isPhaseId(phase) && fullCommit(specVersion)
    && typeof phaseBlob === "string" && blobVersion(phaseBlob) === phaseVersion
    && typeof questionBlob === "string" && blobVersion(questionBlob) === questionVersion;
}

export function boardDecisionPrompt(scope: BoardDecisionScope): Result<Prompt> {
  try {
    if (!validScope(scope)) return changed;
    const { actor, by, projectDir, target, questionTurn } = scope;
    const { action, generation, spec, phase, specVersion, phaseVersion, id, questionVersion } = target;
    const doc = readQuestionDoc(parseDoc(scope.questionBlob)).doc;
    const current = readPhaseDoc(parseDoc(scope.phaseBlob)).doc;
    if (!doc || doc.id !== id || doc.answer || !current || current.id !== phase) return changed;
    const about = aboutOf(doc.about);
    if (about?.spec !== spec || about.phase !== phase) return changed;
    const task = current.tasks.find((t) => t.id === about.task);
    const gate = doc.kind === "gate";
    const request = decisionRequest(target, scope.selector, scope.opening, doc);
    if (!request || (gate && scope.selector)) return changed;
    if ((about.task && !task) || (gate && (!task || nextGateTask(current) !== task.id))) return changed;
    const details = [task?.text, doc.question, doc.recommend].filter((s): s is string => s !== undefined);
    if (!details.every(token) || !token(doc.about)) return changed;
    const fingerprint = Bun.CryptoHasher.hash("sha256", JSON.stringify([
      "board-decision", projectDir, sessionKey(actor.ref), actor.host, by, generation,
      action, spec, phase, specVersion, phaseVersion, id, questionVersion, questionTurn, request,
    ]), "hex");
    const question = [
      `Your answer to ${id} for ${doc.about} in ${projectDir} will be recorded under ${by} (${action}).`,
      ...(task ? [`    Task — ${task.text}`] : []),
      `    Question — ${doc.question}`,
      ...(doc.recommend ? [`    Recommendation — ${doc.recommend}`] : []),
      gate ? "This gate requires your explicit approval. State whether you approve this gate."
        : "Reply with your answer in one line.",
    ].join("\n\n");
    return { ok: true, value: { question, kind: gate ? "approval" : "reply", binding: fingerprint, request } };
  } catch { return changed; }
}

export type AnswerReceipt = { turn: string; userText: string; binding: string; adjacent?: true };

export async function decisionWriter(input: InstalledSelection, deps?: InstalledSelectionDeps) {
  const result = await observedWriter(input, deps);
  if (!result.ok) return result;
  const { executionPath } = input;
  const pair = result.value;
  const observed = result.observed;
  async function read(rpc: PlanningReads, scope: BoardDecisionScope, receipt: AnswerReceipt) {
    if (scope.projectDir !== pair.cwd || !sameSession(pair.own, scope.actor.ref) || receipt.turn !== pair.selectionId) return changed;
    if (!observed) return readConfirmedAnswer(rpc, scope, receipt);
    const { messageId, skill, restart } = observed;
    if (!isRecord(skill) || typeof skill.name !== "string" || selectedSkill([skill], pair.codexRoot) !== executionPath) return changed;
    const exact = { type: "skill", name: skill.name, path: executionPath } as const;
    if (!isDeepStrictEqual(exact, skill)) return changed;
    if (restart) {
      if (restart.turnId !== receipt.turn || restart.questionTurn !== scope.questionTurn || exact.name !== "spec-driven:spec") return changed;
      const prompt = boardDecisionPrompt(scope);
      if (!prompt.ok) return changed;
      return verifyAnswer(rpc, scope, receipt, {
        turnId: receipt.turn, messageId: restart.messageId, skill: exact, text: receipt.userText,
        previous: { turnId: restart.questionTurn, messageId, questionId: restart.questionId, text: prompt.value.request },
      });
    }
    return verifyAnswer(rpc, scope, receipt, { turnId: receipt.turn, messageId, skill: exact, text: receipt.userText });
  }
  return { ok: true, value: structuredClone(pair), observed: structuredClone(observed), read } as const;
}

export function readConfirmedAnswer(rpc: PlanningReads, scope: BoardDecisionScope, receipt: AnswerReceipt) {
  return verifyAnswer(rpc, scope, receipt);
}

async function verifyAnswer(
  rpc: PlanningReads, scope: BoardDecisionScope, receipt: AnswerReceipt, board?: BoardReply,
): Promise<Result<ConfirmedAnswer>> {
  try {
    const expected = structuredClone({ scope, receipt });
    const { actor, by, target, projectDir, questionTurn } = expected.scope;
    const { turn, userText } = expected.receipt;
    const prompt = boardDecisionPrompt(expected.scope);
    if ((expected.receipt.adjacent || expected.scope.selector || expected.scope.opening) && !board?.previous) return changed;
    if (!prompt.ok || !token(turn) || turn === questionTurn || !token(userText)) return changed;
    const { question, kind, binding } = prompt.value;
    const text = decisionText(kind, userText);
    if (!text || binding !== expected.receipt.binding) return changed;
    await checkReceipts(rpc, { author: actor.ref, cwd: projectDir }, [{ questionTurn, question, turn, reply: userText }], board);
    if (!isDeepStrictEqual(expected, { scope, receipt })) return changed;
    return { ok: true, value: { target, actor, by, kind, text } };
  } catch { return changed; }
}

interface Pin { expectedTip: string | null; generation: string; planVersion: number | null }
export interface BoardChangeScope extends Pin {
  cwd: string; common: string; facts: SessionFacts; request: BoardChange;
  changes: FileChange[]; published?: string | null; receipt?: ReceiptSnapshot; landed?: boolean;
}
export interface BoardChangeDeps extends Pick<BoardChangeScope, "cwd" | "common" | "facts" | "generation"> {
  boardSession: BoardSession; env: Env;
  port: RecordPort;
  now(): Date;
  verifySource(scope: BoardChangeScope): Result<true>;
}
const stale = { kind: "refused", reason: "Review the current board, writer and pending change again." } as const;
type Prepared = NonNullable<ReturnType<typeof prepareBoardChange>>;

function recovery(scope: BoardChangeScope, deps: BoardChangeDeps, tip: Tip, prepared: Prepared) {
  const { request, facts, common } = scope;
  if (!("n" in request)) return clearQueue(common);
  const dir = outboxDir(common);
  const receipt = soleReceipt(dir, listOutbox(dir, deps.boardSession.sources));
  const entry = receipt?.entry;
  if (!receipt || !entry?.attempt || !entry.actor || !sameActor(entry.actor, facts) || entry.command !== "field"
    || entry.n !== request.n || !isDeepStrictEqual(entry.args, { ...request.intent, expected: request.prior })) return false;
  const proof = reconcileAttempt(deps.port, tip, entry, entry.attempt);
  if ((proof && !("unchanged" in proof)) || !prepared.original(deps.port, entry.attempt.previous?.[0] ?? entry.attempt.commit)) return false;
  scope.receipt = receipt;
  scope.landed = !!proof;
  if (proof) scope.changes = [];
  if (request.action === "replay") return (!!proof || !("refused" in prepared.result)) && entry.refused === undefined;
  if (proof || !("refused" in prepared.result) || scope.published === request.prior || scope.published === request.intent.value) return false;
  return request.action === "keep-pending" ? entry.refused === undefined : entry.refused === prepared.result.refused;
}

async function sendChange(scope: BoardChangeScope, prepared: Prepared, deps: BoardChangeDeps, current: () => boolean) {
  const { request, common, receipt, facts, expectedTip } = scope;
  const dir = outboxDir(common);
  const tip: Tip = expectedTip ? { kind: "at", sha: expectedTip } : { kind: "absent" };
  const queueMatches = () => receipt ? sameReceipt(dir, receipt, OUTBOX_LOCK) : clearQueue(common);
  const port = approvedRecordPort(deps.port, { tip, changes: scope.changes, receipt, current, queueMatches });
  const options = { validate: validateRecordDoc, boardSession: deps.boardSession };
  if (!receipt) {
    if (request.action !== "field") return writeRecord(port, prepared.run, options);
    const actor = { ref: facts.ref, host: facts.host };
    const args = { ...request.intent, expected: request.prior };
    return sendIntent(port, dir, { actor, session: actor.ref.id, command: "field", args }, {}, options, deps.now(), prepared.run);
  }
  if (request.action === "keep-published") {
    if (!isDeepStrictEqual(port.fetchTip(), tip) || !sameReceipt(dir, receipt) || !current()
      || !removeIfUnchanged(receipt.file, receipt.text)) return stale;
    return { kind: "kept-published" } as const;
  }
  const { entry } = receipt;
  const flushed = await flushOutbox(port, dir, {
    field: (args, managed, actor) => managed && isDeepStrictEqual(actor, entry.actor)
      && isDeepStrictEqual(args, entry.args) ? prepared.run : UNREADABLE,
  }, options);
  if (flushed.kind === "offline" && flushed.pending) return { kind: "queued", pending: flushed.pending } as const;
  if (flushed.kind === "flushed" && current()) {
    if (request.action === "keep-pending" && !flushed.sent && flushed.pending === 1 && flushed.refused.length === 1)
      return { kind: "conflict", entry: flushed.refused[0]! } as const;
    if (flushed.sent === 1 && !flushed.pending) return { kind: "reconciled" } as const;
  }
  return stale;
}

export async function applyBoardDecision(pin: Pin, input: BoardChange,
  authorize: (scope: BoardChangeScope) => Promise<Result<true>>, deps: BoardChangeDeps) {
  try {
    const { expectedTip, generation, planVersion } = pin;
    const { cwd, common, port, boardSession } = deps;
    const { facts, request } = structuredClone({ facts: deps.facts, request: input });
    if (generation !== deps.generation || !GENERATION.test(generation) || !checkoutPath(cwd) || !checkoutPath(common)
      || (expectedTip !== null && !fullCommit(expectedTip)) || facts.host !== hostname() || facts.ref.source.runtime !== "codex"
      || !facts.branch || !token(facts.who) || facts.who === UNKNOWN || !sameSession(boardSession.own, facts.ref)
      || !isDeepStrictEqual(boardWriter(deps).ref, facts.ref)) return stale;
    const tip: Tip = expectedTip === null ? { kind: "absent" } : { kind: "at", sha: expectedTip };
    if (!isDeepStrictEqual(port.fetchTip(), tip)) return stale;
    const opened = openRecordView(port, tip);
    const now = deps.now();
    if (!opened.ok || !canStamp(opened.value, facts, now)) return stale;
    const prepared = prepareBoardChange(request, opened.value, { facts, now, planVersion, statuses: allowedStatuses(cwd) });
    if (!prepared) return stale;
    const scope: BoardChangeScope = { expectedTip, generation, planVersion, cwd, common, facts, request,
      changes: prepared.changes, published: prepared.published };
    if (!recovery(scope, deps, tip, prepared)) return stale;
    const current = () => deps.port === port && deps.boardSession === boardSession && generation === deps.generation
      && isDeepStrictEqual(pin, { expectedTip, generation, planVersion }) && isDeepStrictEqual(input, request)
      && deps.cwd === cwd && deps.common === common && isDeepStrictEqual(facts, deps.facts)
      && isDeepStrictEqual(boardWriter(deps).ref, facts.ref) && deps.verifySource(structuredClone(scope)).ok;
    if (!current()) return stale;
    const copy = structuredClone(scope);
    const reply = await authorize(copy);
    if (reply?.ok !== true || reply.value !== true || !isDeepStrictEqual(copy, scope) || !current()
      || !isDeepStrictEqual(port.fetchTip(), tip) || !current()
      || (scope.receipt ? !sameReceipt(outboxDir(common), scope.receipt) : !clearQueue(common))) return stale;
    return await sendChange(scope, prepared, deps, current);
  } catch { return stale; }
}
