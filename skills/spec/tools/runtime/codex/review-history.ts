import { launchTitle } from "../../launch/title";
import { matchesMessage } from "./interactive-message";
import { reviewInput } from "./pickup-native";
import { isRecord } from "../../core/frontmatter";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { codexSession, nativeRoot, spawnParent } from "./decode";
import type { Pickup } from "./pickup-state";
import type { ProbeRpc } from "./probe-rpc";

export function requireEvidence(value: unknown): asserts value {
  if (!value) throw Error("Missing native review evidence");
}

function token(value: unknown): value is string {
  return typeof value === "string" && terminalWord(value) && value.trim() === value;
}

export function readTurn(row: unknown, initial: boolean, delivery: boolean) {
  requireEvidence(isRecord(row) && token(row.id) && token(row.status) && Array.isArray(row.items));
  const items: Record<string, unknown>[] = [];
  const ids = new Set<string>();
  let final: string | undefined;
  for (const item of row.items) {
    requireEvidence(isRecord(item) && token(item.id) && !ids.has(item.id) && token(item.type)
      && (item.type === "userMessage") === (!delivery && !ids.size) && final === undefined);
    ids.add(item.id);
    items.push(item);
    if (item.type === "agentMessage") {
      requireEvidence(typeof item.text === "string");
      if (item.phase === "final_answer") final = item.text;
      else requireEvidence(item.phase === "commentary");
    }
  }
  if (delivery) return { id: row.id, input: "", final, status: row.status, items };
  const content = row.items[0]?.content;
  requireEvidence(Array.isArray(content));
  // The initial planning request can contain a skill selection. All decisions
  // and visible assignments must be a single, unannotated text message.
  const [input] = content;
  if (!initial) {
    requireEvidence(content.length === 1 && isRecord(input) && input.type === "text" && typeof input.text === "string");
    for (const spans of [input.textElements, input.text_elements]) requireEvidence(spans === undefined || (Array.isArray(spans) && !spans.length));
  }
  return { id: row.id, input: initial ? "" : String(input.text), final, status: row.status, items };
}

// A completed delegation may leave the loaded-thread list while a later
// batch runs. This is historical report evidence only, never a live session.
export function unloadedReport(thread: Record<string, unknown>, id: string, p: Pickup) {
  const parent = spawnParent(thread, id);
  return thread.id === id && thread.cwd === p.cwd && thread.threadSource === "subagent"
    && thread.forkedFromId === null && thread.attachedToThreadId == null && thread.ephemeral !== true
    && parent.ok && !!p.successor && parent.value === p.successor
    && typeof thread.updatedAt === "number" && Number.isSafeInteger(thread.updatedAt)
    && Number.isFinite(new Date(thread.updatedAt * 1000).getTime())
    && isRecord(thread.status) && thread.status.type === "notLoaded" && Object.keys(thread.status).length === 1;
}

type History = "author" | "owner" | "completed-owner" | "delegate" | "delivery" | "publish" | "published" | "reader";

export async function history(rpc: ProbeRpc, p: Pickup, threadId: string, kind: History, legacy = false) {
  requireEvidence(token(threadId));
  const read = await rpc.request("thread/read", { threadId, includeTurns: true });
  requireEvidence(read.ok && isRecord(read.value) && isRecord(read.value.thread));
  const thread = read.value.thread;
  const session = codexSession(read.value, threadId, LOCAL_CODEX, new Date().toISOString());
  const unloaded = kind === "delivery" && unloadedReport(thread, threadId, p);
  requireEvidence(Array.isArray(thread.turns) && (unloaded || (session.ok && session.value.cwd === p.cwd && !session.value.attention)));
  if (kind === "delegate" || kind === "delivery") {
    requireEvidence(thread.threadSource === "subagent" && thread.forkedFromId === null && thread.attachedToThreadId == null
      && (unloaded || (session.ok && session.value.parent?.id === p.successor)) && thread.turns.length === 1);
  } else requireEvidence(session.ok && nativeRoot(thread) && session.value.status === (["owner", "publish", "reader"].includes(kind) ? "busy" : "idle"));

  const author = kind === "author";
  const count = author ? authorWindow(thread.turns) || (p.reviewRoute ? 0 : 4) : 0;
  const rows = author ? thread.turns.slice(-count) : thread.turns;
  const publication = kind === "publish" || kind === "published";
  requireEvidence(author ? count >= 4 && rows.length === count : rows.length > 0 && rows.length <= (publication ? 4 : 3));
  const routed = (kind === "owner" || publication) && !!p.reviewRoute;
  const turns = rows.map((row, i) => readTurn(row, (author || routed || kind === "reader") && !i, kind === "delivery"));
  if (routed) {
    const first = turns[0]!;
    const message = first.items[0];
    requireEvidence(thread.name === launchTitle(p.spec, "review") && thread.ephemeral === false
      && p.reviewTurn === first.id && !!message && message.id === p.reviewMessage && matchesMessage(message.content, reviewInput(p, legacy)));
  }
  const last = turns.at(-1)!;
  if (kind === "published") requireEvidence(last.status === "completed" || last.status === "interrupted");
  if (kind === "completed-owner") requireEvidence(last.status === "completed");
  requireEvidence(new Set(turns.map(t => t.id)).size === turns.length
    && turns.slice(0, -1).every(t => t.status === "completed")
    && (unloaded ? last.status === "completed" : session.ok && (last.status === "inProgress") === (session.value.status === "busy")));
  const page = await rpc.request("thread/turns/list", { threadId, limit: rows.length, sortDirection: "desc" });
  requireEvidence(page.ok && isRecord(page.value) && Array.isArray(page.value.data)
    && (author || page.value.nextCursor === null) && page.value.data.length === rows.length
    && page.value.data.every((t, i) => isRecord(t) && t.id === turns.at(-1 - i)?.id && t.status === turns.at(-1 - i)?.status));
  return turns;
}

export function authorWindow(rows: unknown[]) {
  const start = rows.findLastIndex(row => isRecord(row) && Array.isArray(row.items)
    && row.items[0]?.content?.some((item: unknown) => isRecord(item) && item.type === "skill"));
  return start < 0 || rows.length - start > 20 ? 0 : rows.length - start;
}
