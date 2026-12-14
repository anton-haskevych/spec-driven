import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { managedBoard } from "../../commands/managed-board";
import type { ConfirmedAnswer } from "../../commands/managed-questions";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { isRecord } from "../../core/frontmatter";
import { isGateItem } from "../../core/gate";
import type { Result } from "../../core/result";
import { SPEC_NAME } from "../../launch/title";
import { questionDocPath } from "../../plan/kinds";
import { decisionText } from "../../questions/decision";
import { nextGateTask } from "../../questions/plans";
import { aboutOf } from "../../questions/question-doc";
import { approvedFieldTip as approvedTip } from "../codex/field-request-guard";
import { readEntry } from "../codex/managed-entry-intent";
import { registeredQuestion } from "../codex/registered-question";
import type { ClaudeEntryReceipt } from "./active-capture";
import { approval, type ActiveDecision } from "./active-plan";
import { activePlanWriter } from "./active-plan-writer";
import type { ClaudePairedDeps } from "./paired-entry";
import { readPickupTurns } from "./pickup-authority-transcript";

type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;
type Turns = NonNullable<Awaited<ReturnType<typeof readPickupTurns>>>;
export type AnswerRequest = { action: "answer"; spec: string; phase: string };
type Scope = {
  request: AnswerRequest; requestTurn: string; question: string; caller: ClaudeEntryReceipt; selectionId: string;
  head: string; branch: string; originKey: string; tip: string; decision: ConfirmedAnswer;
};

export interface ClaudeAnswerAuthority {
  authorize(scope: Scope, signal: AbortSignal): Promise<Result<ActiveDecision<Scope>>>;
}

const stale = { ok: false, reason: "Verify the current registered Claude writer and request a fresh preview of the open question." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function validAnswerRequest(input: unknown): input is AnswerRequest {
  if (!isRecord(input)) return false;
  const { action, spec, phase } = input;
  return action === "answer" && typeof spec === "string" && SPEC_NAME.test(spec) && typeof phase === "string"
    && isPhaseId(phase) && normalizePhaseHint(phase) === phase && isDeepStrictEqual(input, { action, spec, phase });
}

function proposal(writer: Writer, request: AnswerRequest, turns: Turns, prompt: Turns["current"]) {
  const { caller, generation, git, pin } = writer;
  const { selectionId, ...prior } = caller;
  const { cwd, common, ref: own } = caller;
  const { spec, phase } = request;
  if (!validAnswerRequest(request) || prompt.text !== "answer " + spec + " " + phase) return;
  const { holder } = writer.bind({ spent: () => false, granted: async () => false }).scope;
  const target = registeredQuestion({ cwd, common, git, holder, generation, own, branch: pin.branch }, request);
  if (!target || target.open.length !== 1 || nextGateTask(target.current)) return;
  const [doc] = target.open;
  if (!doc || doc.kind !== "question") return;
  const about = aboutOf(doc.about);
  if (!about || about.spec !== spec || about.phase !== phase) return;
  const task = target.current.tasks.find(row => row.id === about.task);
  if (about.task && (!task || task.gate || isGateItem(task.text))) return;
  const questionVersion = target.view.version(questionDocPath(spec, doc.id));
  if (!questionVersion) return;
  const operation = { ...target.target, action: request.action, id: doc.id, questionVersion };
  const { id, promptId, promptIndex, turnIndex } = prompt;
  const tip = target.tip.sha;
  const key = digest([prior, holder, pin, turns.file, id, promptId, promptIndex, turnIndex, tip, operation]);
  const question = [
    "Your answer to " + doc.id + " for " + doc.about + " in " + JSON.stringify(cwd) + " will be recorded under " + JSON.stringify(holder.user) + ".",
    ...(task ? ["Task " + JSON.stringify(task.text)] : []),
    "Question " + JSON.stringify(doc.question),
    ...(doc.recommend ? ["Recommendation " + JSON.stringify(doc.recommend)] : []),
    "Reply with your answer in one line. This session stays registered.",
  ].join("\n\n");
  const file = join(common, "spec-driven-claude-answer-" + digest([own, id]) + ".json");
  return { operation, actor: target.actor, by: holder.user, question, tip, file, receipt: digest([key, question]) };
}

function transcript(writer: Writer, read: typeof readPickupTurns) {
  const { cwd, ref } = writer.caller;
  return read(writer.home, cwd, ref.id, AbortSignal.timeout(5000));
}

export async function prepareActiveClaudeAnswer(input: AnswerRequest, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns): Promise<Result<string>> {
  try {
    const request = structuredClone(input);
    if (!validAnswerRequest(request)) return stale;
    const writer = await activePlanWriter(deps);
    if (!writer) return stale;
    const turns = await transcript(writer, read);
    if (!turns) return stale;
    const draft = proposal(writer, request, turns, turns.current);
    if (!draft || !await writer.current() || !isDeepStrictEqual(turns, await transcript(writer, read))
      || !createExclusive(draft.file, draft.receipt, crypto.randomUUID())) return stale;
    return { ok: true, value: draft.question };
  } catch { return stale; }
}

export async function confirmActiveClaudeAnswer(input: AnswerRequest, authority: ClaudeAnswerAuthority, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns) {
  try {
    const request = structuredClone(input);
    if (!validAnswerRequest(request) || typeof authority?.authorize !== "function") return stale;
    const writer = await activePlanWriter(deps);
    if (!writer) return stale;
    const turns = await transcript(writer, read);
    if (!turns?.previous?.final) return stale;
    const draft = proposal(writer, request, turns, turns.previous);
    if (!draft || draft.question !== turns.previous.final) return stale;
    const { operation, actor, by, file, receipt, question, tip } = draft;
    const text = decisionText("reply", turns.current.text);
    if (!text || readEntry(file) !== receipt) return stale;
    const decision: ConfirmedAnswer = { target: operation, actor, by, kind: "reply", text };
    const { caller, pin: { head, branch, originKey } } = writer;
    const scope: Scope = { caller, selectionId: caller.selectionId, request, requestTurn: turns.previous.id, head,
      branch, originKey, question, tip, decision };
    const expected = { scope, turn: turns.current.id, approved: true, unanswered: false };
    const stamp = () => lstatSync(turns.file[0]!, { bigint: true }).ctimeNs;
    const original = stamp();
    const consumed = digest([receipt, caller.selectionId, turns.current.id]);
    const spent = () => stamp() === original && readEntry(file) === consumed;
    const verified = async () => await approval(authority, expected) && isDeepStrictEqual(turns, await transcript(writer, read));
    if (!await writer.current() || !await verified() || stamp() !== original || !changeIfUnchanged(file, receipt, consumed)) return stale;
    const granted = async () => spent() && await verified() && spent();
    const selected = writer.bind({ spent, granted });
    return await managedBoard(caller.cwd, operation, {
      ...selected.bound, seams: approvedTip(caller.common, tip),
      async readConfirmedAnswer() {
        return await granted() ? { ok: true, value: structuredClone(decision) } : stale;
      },
    });
  } catch { return stale; }
}
