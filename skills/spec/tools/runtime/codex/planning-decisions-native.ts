import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { terminalWord } from "../../launch/request";
import { nativeRoot, codexSession, PAGE_SIZE } from "./decode";
import type { PlanningPrompt } from "./planning-decisions";
import type { PlanningScope } from "./planning-evidence";

type Page = { threadId: string } & (
  | { method: "thread/turns/list"; sortDirection: "desc" }
  | { method: "thread/items/list"; turnId: string; sortDirection: "asc" }
);
type Method = "thread/read" | Page["method"];
type Read = (method: Method, params: Record<string, unknown>) => Promise<Result<unknown>>;
export interface PlanningReads { request: Read }

type Scope = Pick<PlanningScope, "author" | "cwd">;
type Receipt = Pick<PlanningPrompt, "questionTurn" | "turn"> & { question: string; reply: string };
type Row = Record<string, unknown>;
export interface BoardReply {
  turnId: string;
  messageId: string;
  skill: { type: "skill"; name: string; path: string };
  text: string;
  previous?: { turnId: string; messageId: string; questionId: string; text: string };
}

function requireReceipt(ok: unknown): asserts ok {
  if (!ok) throw Error("Planning receipt unavailable");
}

function token(value: unknown): value is string {
  return typeof value === "string" && terminalWord(value) && value.trim() === value;
}

async function scan(read: Read, page: Page, visit: (row: Row) => unknown) {
  const { method, ...params } = page;
  const cursors = new Set<string>();
  const ids = new Set<string>();
  let cursor: string | undefined;
  do {
    const response = await read(method, { ...params, limit: PAGE_SIZE, ...(cursor && { cursor }) });
    requireReceipt(response.ok && isRecord(response.value));
    const { data, nextCursor } = response.value;
    requireReceipt(Array.isArray(data) && data.length > 0 && data.length <= PAGE_SIZE);
    for (const row of data) {
      requireReceipt(isRecord(row));
      const id = visit(row);
      requireReceipt(token(id) && !ids.has(id));
      ids.add(id);
    }
    if (nextCursor === null) return;
    requireReceipt(token(nextCursor) && !cursors.has(nextCursor));
    cursors.add(nextCursor);
    cursor = nextCursor;
  } while (cursor);
}

async function activeRoot(read: Read, scope: Scope, board?: BoardReply, expectedQuestion?: string) {
  const { id, source } = scope.author;
  const result = await read("thread/read", { threadId: id, includeTurns: !!board });
  requireReceipt(result.ok && isRecord(result.value) && source.runtime === "codex");
  const t = result.value.thread;
  requireReceipt(isRecord(t) && nativeRoot(t));
  const session = codexSession(result.value, id, { runtime: source.runtime, key: source.key }, new Date().toISOString());
  requireReceipt(session.ok && session.value.cwd === scope.cwd && session.value.status === "busy" && !session.value.attention);
  if (board) {
    requireReceipt(Array.isArray(t.turns) && t.turns.slice(0, -1).every(turn =>
      isRecord(turn) && turn.id !== board.turnId && turn.status !== "inProgress"));
    const current = t.turns.at(-1);
    if (board.previous) {
      const prior = t.turns.at(-2);
      requireReceipt(isRecord(prior) && prior.id === board.previous.turnId && prior.status === "completed" && Array.isArray(prior.items));
      const question = prior.items.at(-1);
      requireReceipt(isRecord(question) && question.type === "agentMessage" && question.phase === "final_answer"
        && question.id === board.previous.questionId && question.text === expectedQuestion
        && prior.items.slice(1, -1).every(item => isRecord(item) && item.type !== "userMessage"
          && !(item.type === "agentMessage" && item.phase === "final_answer")));
      previousRequest(prior.items[0], board);
    }
    requireReceipt(isRecord(current) && current.id === board.turnId && current.status === "inProgress" && Array.isArray(current.items));
    const [message, ...remaining] = current.items;
    requireReceipt(isRecord(message) && message.type === "userMessage"
      && remaining.every(item => isRecord(item) && item.type !== "userMessage" && item.id !== board.messageId));
    exactReply(message, board.text, board);
  }
  return session.value.changedAt;
}

async function checkTurns(read: Read, threadId: string, turns: readonly string[]) {
  let index = turns.length - 1;
  await scan(read, { method: "thread/turns/list", threadId, sortDirection: "desc" }, ({ id, status }) => {
    if (index >= 0) {
      requireReceipt(id === turns[index] && status === (index === turns.length - 1 ? "inProgress" : "completed"));
      index--;
    } else {
      requireReceipt(status === "completed" || status === "interrupted" || status === "failed");
    }
    return id;
  });
  requireReceipt(index < 0);
}

function previousRequest(item: unknown, board: BoardReply) {
  const prior = board.previous;
  requireReceipt(prior && isRecord(item) && item.type === "userMessage" && item.id === prior.messageId
    && Array.isArray(item.content) && item.content.length === 2);
  const [first, second] = item.content;
  const [text, skill] = isDeepStrictEqual(first, board.skill) ? [second, first] : [first, second];
  requireReceipt(isDeepStrictEqual(skill, board.skill));
  exactText(text, prior.text);
}

function exactReply(item: Row, text: string, board?: BoardReply) {
  const { content } = item;
  requireReceipt(Array.isArray(content) && content.length === (board && !board.previous ? 2 : 1) && isRecord(content[0]));
  if (board) requireReceipt(item.id === board.messageId && (board.previous || isDeepStrictEqual(content[1], board.skill)));
  exactText(content[0], text);
}

function exactText(input: unknown, text: string) {
  requireReceipt(isRecord(input) && input.type === "text" && input.text === text);
  for (const spans of [input.text_elements, input.textElements]) {
    requireReceipt(spans === undefined || (Array.isArray(spans) && spans.length === 0));
  }
}

type Original = { text: string; skillPath: string; currentTurn: string };
type Expected = { question?: string; reply?: string; pastReply?: boolean; original?: Original; board?: BoardReply };

async function checkItems(read: Read, threadId: string, turnId: string, expected: Expected) {
  const { board, original } = expected;
  let first = true;
  let final = false;
  await scan(read, { method: "thread/items/list", threadId, turnId, sortDirection: "asc" }, (row) => {
    const { item } = row;
    requireReceipt(row.turnId === turnId && isRecord(item) && token(item.type) && !final);
    if (first) {
      requireReceipt(item.type === "userMessage");
      if (original) {
        requireReceipt(Array.isArray(item.content) && item.content.length === 2);
        const skill = item.content.find(part => part?.type === "skill");
        requireReceipt(skill?.path === original.skillPath && ["spec", "spec-driven:spec"].includes(skill.name));
        exactText(item.content.find(part => part?.type === "text"), original.text);
      }
      if (board?.previous && expected.question) previousRequest(item, board);
      if (expected.reply) exactReply(item, expected.reply, board);
      first = false;
    } else {
      requireReceipt(item.type !== "userMessage");
    }
    if (item.type === "agentMessage") {
      requireReceipt(typeof item.text === "string");
      if (item.phase === "final_answer") {
        requireReceipt(expected.pastReply || item.text === expected.question);
        if (board?.previous) requireReceipt(item.id === board.previous.questionId);
        final = true;
      } else requireReceipt(item.phase === "commentary");
    }
    return item.id;
  });
  requireReceipt(!first && (expected.pastReply || final === !!expected.question));
}

async function inspect(read: Read, scope: Scope, receipts: readonly Receipt[], board?: BoardReply) {
  if (board?.previous) requireReceipt(board.previous.turnId === receipts[0]?.questionTurn
    && token(board.previous.messageId) && token(board.previous.questionId) && token(board.previous.text)
    && new Set([board.messageId, board.previous.messageId, board.previous.questionId]).size === 3);
  if (board) requireReceipt(receipts.length === 1 && board.turnId === receipts[0]?.turn && board.text === receipts[0]?.reply
    && token(board.messageId) && board.skill.type === "skill" && token(board.skill.name) && token(board.skill.path));
  const threadId = scope.author.id;
  const turns = [receipts[0]!.questionTurn, ...receipts.map((p) => p.turn)];
  const changedAt = await activeRoot(read, scope, board, receipts[0]?.question);
  await checkTurns(read, threadId, turns);
  for (const [i, turn] of turns.entries()) {
    await checkItems(read, threadId, turn, { question: receipts[i]?.question, reply: receipts[i - 1]?.reply, board });
  }
  await checkTurns(read, threadId, turns);
  const latest = receipts.at(-1)!;
  await checkItems(read, threadId, latest.turn, { reply: latest.reply, board });
  requireReceipt(await activeRoot(read, scope, board, receipts[0]?.question) === changedAt);
}

async function historicTurns(read: Read, threadId: string, turns: string[]) {
  const rows: { id: string; status: string }[] = [];
  await scan(read, { method: "thread/turns/list", threadId, sortDirection: "desc" }, ({ id, status }) => {
    requireReceipt(token(id) && typeof status === "string");
    const active = !rows.length;
    requireReceipt(active ? status === "inProgress" : ["completed", "interrupted", "failed"].includes(status));
    rows.push({ id, status });
    return id;
  });
  const start = rows.findIndex(row => row.id === turns.at(-1));
  requireReceipt(start >= 0 && rows[start]!.status !== "failed");
  for (const [i, id] of turns.toReversed().entries()) {
    const row = rows[start + i];
    requireReceipt(row?.id === id && (!i || row.status === "completed"));
  }
  return rows[0]!.id;
}

export function checkPriorInstruction(rpc: PlanningReads, scope: Scope, turn: string, original: Original) {
  return boundedRead(rpc, async read => {
    const id = scope.author.id;
    const at = await activeRoot(read, scope);
    requireReceipt(original.currentTurn !== turn && await historicTurns(read, id, [turn]) === original.currentTurn);
    await checkItems(read, id, turn, { original, pastReply: true });
    requireReceipt(await historicTurns(read, id, [turn]) === original.currentTurn && await activeRoot(read, scope) === at);
  });
}
// This read can confirm a prior attempt. It must never authorize a new send.
export function checkPriorReceipts(rpc: PlanningReads, scope: Scope, receipts: readonly Receipt[], original?: Original) {
  return boundedRead(rpc, async read => {
    const threadId = scope.author.id;
    const turns = [receipts[0]!.questionTurn, ...receipts.map(r => r.turn)];
    const at = await activeRoot(read, scope);
    const current = await historicTurns(read, threadId, turns);
    if (original) requireReceipt(original.currentTurn === current && !turns.includes(current));
    for (const [i, turn] of turns.entries()) {
      await checkItems(read, threadId, turn, { question: receipts[i]?.question, reply: receipts[i - 1]?.reply,
        original: i === 0 ? original : undefined, pastReply: i === receipts.length && turn !== current });
    }
    requireReceipt(await historicTurns(read, threadId, turns) === current && await activeRoot(read, scope) === at);
  });
}

export function checkReceipts(rpc: PlanningReads, scope: Scope, receipts: readonly Receipt[], board?: BoardReply) {
  return boundedRead(rpc, read => inspect(read, scope, receipts, board));
}

export async function boundedRead(rpc: PlanningReads, action: (read: Read) => Promise<void>) {
  const timeout = AbortSignal.timeout(10_000);
  const deadline = Promise.withResolvers<never>();
  const abort = () => deadline.reject(Error("Planning observation timed out"));
  timeout.addEventListener("abort", abort, { once: true });
  let remaining = 40;
  const read: Read = async (method, params) => {
    requireReceipt(!timeout.aborted && remaining-- > 0);
    const result = await rpc.request(method, params);
    timeout.throwIfAborted();
    return result;
  };
  try {
    await Promise.race([action(read), deadline.promise]);
  } finally {
    timeout.removeEventListener("abort", abort);
  }
}
