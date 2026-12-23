import { isRecord } from "../../core/frontmatter";
import { LOCAL_CODEX } from "../sessions";
import { terminalWord } from "../../launch/request";
import { nativeRoot, codexSession } from "./decode";
import type { InstalledSelection } from "./installed-selection";
import type { ProbeRpc } from "./probe-rpc";
import { selectedSkill } from "./writer-selection";

export type Bootstrap = Omit<InstalledSelection, "read">;
export type CaptureRequest = Bootstrap | (Omit<Bootstrap, "executionPath"> & { restart: "question" | "reply" });

export function token(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && terminalWord(value) && value.trim() === value;
}

export const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function replyTo(items: unknown[], turn: Record<string, unknown>) {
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
  return { turnId: turn.id, messageId: message.id, questionId: question.id,
    questionHash: digest(question.text), answerHash: digest(input.text) };
}

function selectedMessage(selected: Record<string, unknown>, input: CaptureRequest, root: string) {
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

type ObservedRequest = NonNullable<ReturnType<typeof selectedMessage>> & { reply: ReturnType<typeof replyTo> };

function requestOf(value: unknown, input: CaptureRequest, root: string): ObservedRequest | undefined {
  const { expectedOwn: { id: threadId }, cwd } = input;
  if (!isRecord(value) || !isRecord(value.thread)) return;
  const thread = value.thread;
  if (!nativeRoot(thread) || !Array.isArray(thread.turns)) return;
  const session = codexSession(value, threadId, LOCAL_CODEX, new Date().toISOString());
  if (!session.ok || session.value.cwd !== cwd || session.value.status !== "busy" || session.value.attention) return;
  const turn = thread.turns.at(-1);
  if (!isRecord(turn) || !token(turn.id) || turn.status !== "inProgress" || !Array.isArray(turn.items)
    || thread.turns.slice(0, -1).some(t => !isRecord(t) || t.id === turn.id || t.status === "inProgress")) return;
  const replying = "restart" in input && input.restart === "reply";
  const selected = replying ? thread.turns.at(-2) : turn;
  if (!isRecord(selected) || !token(selected.id) || !Array.isArray(selected.items)
    || (replying && (selected.status !== "completed" || thread.turns.slice(0, -2).some(t => t.id === selected.id)))) return;
  const selection = selectedMessage(selected, input, root);
  if (!selection) return;
  const reply = replying ? replyTo(selected.items, turn) : undefined;
  if (replying && !reply) return;
  return { ...selection, reply };
}

export async function active(rpc: ProbeRpc, input: CaptureRequest, root: string, signal: AbortSignal) {
  const threadId = input.expectedOwn.id;
  const thread = await rpc.request("thread/read", { threadId, includeTurns: true });
  if (!thread.ok || signal.aborted) return;
  const request = requestOf(thread.value, input, root);
  if (!request) return;
  const limit = request.reply ? 2 : 1;
  const latest = await rpc.request("thread/turns/list", { threadId, sortDirection: "desc", limit });
  if (!latest.ok || signal.aborted || !isRecord(latest.value) || !Array.isArray(latest.value.data)
    || latest.value.data.length !== limit) return;
  const [turn, prior] = latest.value.data;
  if (request.reply && (!isRecord(prior) || prior.id !== request.observed.turnId || prior.status !== "completed")) return;
  if (isRecord(turn) && turn.id === (request.reply?.turnId ?? request.observed.turnId) && turn.status === "inProgress") return request;
}
