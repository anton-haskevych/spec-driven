import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { codexThread } from "../identity";
import { endOfAnswer, type OverseerChat, type PersonMessage } from "../overseer-chat";
import { connectDaemon } from "./daemon";
import type { ProbeRpc } from "./probe-rpc";

export function codexChat(connect: () => Promise<Result<ProbeRpc>> = connectDaemon): OverseerChat {
  return {
    async messages(session) {
      const threadId = codexThread(session);
      if (threadId === undefined) return { ok: false, reason: `${session} is no Codex thread` };
      const connection = await connect();
      if (!connection.ok) return { ok: false, reason: `cannot reach Codex: ${connection.reason}` };
      try { return { ok: true, value: personMessages(threadId, await itemsOf(connection.value, threadId)) }; }
      catch (error) { return { ok: false, reason: error instanceof Error ? error.message : String(error) }; }
      finally { connection.value.close(); }
    },
    permissions: async () => ({ ok: false, reason: "Codex chats don't move by themselves yet. The user opens a new chat and types /spec oversee-crew there" }),
    show: (session) => ({ link: `codex://threads/${codexThread(session)}` }),
  };
}

type Row = Record<string, unknown>;

// One answer may hold 2 MB, and single items of real chats had 250 KB.
const ITEMS_A_PAGE = 10;

async function itemsOf(rpc: ProbeRpc, threadId: string): Promise<Row[]> {
  const items: Row[] = [];
  for (let cursor: unknown; cursor !== null;) {
    const read = await rpc.request("thread/items/list", { threadId, limit: ITEMS_A_PAGE, sortDirection: "asc", deferImages: true, ...(cursor !== undefined && { cursor }) });
    if (!read.ok) throw Error(read.reason);
    if (!isRecord(read.value) || !Array.isArray(read.value.data) || read.value.nextCursor === undefined || read.value.nextCursor === cursor) throw Error("Codex answered without this thread's items");
    items.push(...read.value.data.filter(isRecord));
    cursor = read.value.nextCursor;
  }
  return items;
}

// What another thread or a tool sends is an item of another type. Only the first message may be one our own launch wrote.
function personMessages(threadId: string, rows: readonly Row[]): PersonMessage[] {
  const messages: PersonMessage[] = [];
  let before = "";
  for (const { item, startedAtMs: at } of rows) {
    if (!isRecord(item)) continue;
    if (item.type === "agentMessage" && typeof item.text === "string") before = item.text;
    if (item.type !== "userMessage" || typeof item.id !== "string") continue;
    // Some threads count their items from one.
    messages.push({ id: `${item.id}@${threadId.slice(-8)}`, text: textOf(item.content), sender: messages.length ? "person" : "unclear", ...(typeof at === "number" && { at }), ...(before && { before: endOfAnswer(before) }) });
  }
  return messages;
}

function textOf(content: unknown): string {
  const texts = Array.isArray(content) ? content.flatMap((part) => isRecord(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []) : [];
  return texts.join("\n") || "[an attachment without text]";
}
