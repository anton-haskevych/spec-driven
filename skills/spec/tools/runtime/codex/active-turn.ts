import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { NumberedTurn } from "../../launch/numbered-choice";
import { terminalWord } from "../../launch/request";
import { nativeRoot, codexSession } from "./decode";
import type { InstalledSelection } from "./installed-selection";
import type { ProbeRpc } from "./probe-rpc";
import { selectedSkill } from "./writer-selection";

export type Bootstrap = Omit<InstalledSelection, "read">;
export type History = (thread: Record<string, unknown>) => boolean;
export type CompletedLauncher = boolean | "unloaded";
export type CaptureRequest = Bootstrap | (Omit<Bootstrap, "executionPath"> & {
  restart: "question" | "reply"; firstLaunch?: string; history?: History; completedLauncher?: CompletedLauncher;
  numbered?: NumberedTurn;
});

export function token(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && terminalWord(value) && value.trim() === value;
}

export const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function replyTo(items: unknown[], turn: Record<string, unknown>) {
  return plainReply(items, turn)?.evidence;
}

export function plainReply(items: unknown[], turn: Record<string, unknown>) {
  const question = items.at(-1);
  if (!isRecord(question) || question.type !== "agentMessage" || question.phase !== "final_answer"
    || !token(question.id) || typeof question.text !== "string" || !token(turn.id) || !Array.isArray(turn.items)
    || items.slice(0, -1).some(item => isRecord(item) && item.type === "agentMessage" && item.phase === "final_answer")) return;
  const [message, ...rest] = turn.items;
  if (!isRecord(message) || message.type !== "userMessage" || !token(message.id)
    || !Array.isArray(message.content) || message.content.length !== 1
    || rest.some(item => !isRecord(item) || item.type === "userMessage" || item.id === message.id)) return;
  const [input] = message.content;
  if (!isRecord(input) || input.type !== "text" || typeof input.text !== "string") return;
  for (const spans of [input.textElements, input.text_elements])
    if (spans !== undefined && (!Array.isArray(spans) || spans.length)) return;
  return { text: input.text, evidence: { turnId: turn.id, messageId: message.id, questionId: question.id,
    questionHash: digest(question.text), answerHash: digest(input.text) } };
}

export function selectedMessage(selected: Record<string, unknown>, input: CaptureRequest, root: string) {
  const { expectedOwn: { id: threadId }, cwd } = input;
  if (!token(selected.id) || !Array.isArray(selected.items)) return;
  const [message, ...remaining] = selected.items;
  if (!isRecord(message) || message.type !== "userMessage" || !token(message.id)
    || remaining.some(item => !isRecord(item) || item.type === "userMessage" || item.id === message.id)
    || !Array.isArray(message.content)) return;
  const executionPath = selectedSkill(message.content, root);
  if (!executionPath || ("executionPath" in input && executionPath !== input.executionPath)) return;
  const item = message.content.find(entry => entry.type === "skill");
  const skill = { type: "skill", name: item.name, path: executionPath };
  const text = message.content.find(entry => entry.type === "text");
  const plain = message.content.length === 2 && text && [text.textElements, text.text_elements].every(
    spans => spans === undefined || (Array.isArray(spans) && !spans.length));
  return { digest: digest(message.content), requestHash: plain ? digest(text.text) : undefined,
    observed: { threadId, cwd, turnId: selected.id, messageId: message.id, skill } };
}

function adjacentMenuTurns(turns: unknown[], input: CaptureRequest, root: string, expected: NumberedTurn) {
  const confirming = "restart" in input && input.restart === "reply";
  const questions = expected.confirmations;
  if (questions && (!confirming || expected.preview || !Array.isArray(questions)
    || questions.length < 1 || questions.length > 2)) return;
  const count = questions?.length ?? Number(confirming);
  const tail = turns.slice(-(3 + count + Number(!!expected.preview)));
  const [start, closed] = tail;
  const prior = expected.preview ? tail[2] : closed;
  const picked = tail.at(-1 - count);
  const answer = tail.at(-1);
  if (!isRecord(start) || !isRecord(closed) || !isRecord(picked)
    || start.status !== "completed" || closed.status !== "completed" || !Array.isArray(start.items) || !Array.isArray(closed.items)
    || !isRecord(prior) || prior.status !== "completed" || !Array.isArray(prior.items)
    || !Array.isArray(picked.items) || (confirming && (picked.status !== "completed" || !isRecord(answer)))) return;
  const selected = selectedMessage(start, input, root);
  const approval = replyTo(start.items, closed);
  const preview = expected.preview && replyTo(closed.items, prior);
  if (expected.preview && (!preview || preview.questionHash !== expected.menu || preview.answerHash !== digest(expected.preview.choice)
    || digest(preview) !== expected.preview.binding)) return;
  const choice = replyTo(prior.items, picked);
  const decisions = [];
  for (let i = 0; i < count; i++) {
    const before = tail.at(i - count - 1);
    const after = tail.at(i - count);
    if (!isRecord(before) || before.status !== "completed" || !Array.isArray(before.items) || !isRecord(after)) return;
    const decision = replyTo(before.items, after);
    if (!decision || (questions && (decision.questionHash !== questions[i] || decision.answerHash !== digest("Yes, launch")))) return;
    decisions.push(decision);
  }
  const reply = decisions.at(-1) ?? choice;
  if (!selected || !approval || !choice || !reply || selected.requestHash !== digest(expected.handoff)
    || selected.observed.skill.path !== join(root, "skills/spec/SKILL.md")
    || approval.answerHash !== digest("Yes, publish and hand off") || choice.questionHash !== (expected.preview?.question ?? expected.menu)
    || choice.answerHash !== digest(expected.choice)) return;
  const replies = [approval, ...(preview ? [preview] : []), choice, ...decisions];
  const ids = [selected.observed.turnId, ...replies.map(item => item.turnId)];
  const messages = [selected.observed.messageId, ...replies.flatMap(item => [item.messageId, item.questionId])];
  if (new Set(ids).size !== ids.length || new Set(messages).size !== messages.length
    || turns.slice(0, -ids.length).some(t => !isRecord(t) || ids.includes(String(t.id)))) return;
  return { digest: selected.digest, observed: selected.observed, requestHash: choice.answerHash, reply,
    numbered: { approval, choice, ids, initial: selected.requestHash,
      ...(questions && { decisionBindings: decisions.map(digest) }) } };
}

type ObservedRequest = NonNullable<ReturnType<typeof selectedMessage>> & {
  reply: ReturnType<typeof replyTo>;
  idle?: boolean;
  unloaded?: boolean;
  numbered?: NonNullable<ReturnType<typeof adjacentMenuTurns>>["numbered"];
};

export function requestOf(value: unknown, input: CaptureRequest, root: string): ObservedRequest | undefined {
  const { expectedOwn: { id: threadId }, cwd } = input;
  if (!isRecord(value) || !isRecord(value.thread)) return;
  const thread = value.thread;
  if (!nativeRoot(thread) || !Array.isArray(thread.turns)) return;
  const completed = "completedLauncher" in input && input.completedLauncher;
  const unloaded = completed === "unloaded";
  const session = codexSession(value, threadId, LOCAL_CODEX, new Date().toISOString());
  const idle = completed && session.ok && session.value.status === "idle";
  if (unloaded) {
    if (!("restart" in input) || thread.id !== threadId || thread.cwd !== cwd || thread.ephemeral !== false
      || !isDeepStrictEqual(thread.status, { type: "notLoaded" }) || typeof thread.updatedAt !== "number"
      || !Number.isSafeInteger(thread.updatedAt) || !Number.isFinite(new Date(thread.updatedAt * 1000).getTime())) return;
  } else if (!session.ok || session.value.cwd !== cwd || (!idle && session.value.status !== "busy") || session.value.attention) return;
  if ("firstLaunch" in input && (thread.ephemeral !== false || thread.name !== input.firstLaunch || thread.turns.length !== 1)) return;
  if ("history" in input && input.history && !input.history(thread)) return;
  const turn = thread.turns.at(-1);
  if (!isRecord(turn) || !token(turn.id) || turn.status !== (idle || unloaded ? "completed" : "inProgress") || !Array.isArray(turn.items)
    || thread.turns.slice(0, -1).some(t => !isRecord(t) || t.id === turn.id || t.status === "inProgress")) return;
  const replying = "restart" in input && input.restart === "reply";
  const launcher = { ...(idle && { idle: true }), ...(unloaded && { unloaded: true }) };
  if ("numbered" in input && input.numbered) {
    if (input.history || input.firstLaunch) return;
    const selected = adjacentMenuTurns(thread.turns, input, root, input.numbered);
    return selected && { ...selected, ...launcher };
  }
  const selected = replying ? thread.turns.at(-2) : turn;
  if (!isRecord(selected) || !token(selected.id) || !Array.isArray(selected.items)
    || (replying && (selected.status !== "completed" || thread.turns.slice(0, -2).some(t => t.id === selected.id)))) return;
  const selection = selectedMessage(selected, input, root);
  if (!selection) return;
  const reply = replying ? replyTo(selected.items, turn) : undefined;
  if (replying && !reply) return;
  return { ...selection, reply, ...launcher };
}

export async function active(rpc: ProbeRpc, input: CaptureRequest, root: string, signal: AbortSignal) {
  const threadId = input.expectedOwn.id;
  const thread = await rpc.request("thread/read", { threadId, includeTurns: true });
  if (!thread.ok || signal.aborted) return;
  const request = requestOf(thread.value, input, root);
  if (!request) return;
  const numbered = request.numbered;
  const limit = numbered ? numbered.ids.length : request.reply ? 2 : 1;
  const latest = await rpc.request("thread/turns/list", { threadId, sortDirection: "desc", limit });
  if (!latest.ok || signal.aborted || !isRecord(latest.value) || !Array.isArray(latest.value.data)
    || latest.value.data.length !== limit) return;
  if ("firstLaunch" in input && latest.value.nextCursor !== null) return;
  const [turn, prior] = latest.value.data;
  if (numbered) {
    const ids = numbered.ids.toReversed();
    if (latest.value.data.some((t, i) => !isRecord(t) || t.id !== ids[i] || (i > 0 && t.status !== "completed"))) return;
  } else if (request.reply && (!isRecord(prior) || prior.id !== request.observed.turnId || prior.status !== "completed")) return;
  if (isRecord(turn) && turn.id === (request.reply?.turnId ?? request.observed.turnId)
    && turn.status === (request.idle || request.unloaded ? "completed" : "inProgress")) return request;
}
