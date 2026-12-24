import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { systemAsyncRunner } from "../../core/run";
import type { LiveSession } from "../../sessions/live";
import { fileTail } from "../../sessions/usage";
import { codexThread } from "../identity";
import { endOfAnswer, type OverseerChat, type PersonMessage } from "../overseer-chat";
import { logOf, rightsInLog, turnRuns } from "./chat-log";
import { connectDaemon } from "./daemon";
import { isInsideDesktop, openInDesktop } from "./desktop";
import { isLoaded, nextChat, type NextChatPorts } from "./next-chat";
import { withOwnServer } from "./own-server";
import type { ProbeRpc } from "./probe-rpc";

type Connect = () => Promise<Result<ProbeRpc>>;

const system = (connect: Connect): NextChatPorts => ({ connect, own: withOwnServer, isInsideDesktop: () => isInsideDesktop(systemAsyncRunner), open: (link) => openInDesktop(systemAsyncRunner, link) });

export function codexChat(connect: Connect = connectDaemon): OverseerChat {
  async function ask<T>(session: string, work: (rpc: ProbeRpc, threadId: string) => Promise<Result<T>>): Promise<Result<T>> {
    const threadId = codexThread(session);
    if (threadId === undefined) return { ok: false, reason: `${session} is no Codex thread` };
    const connection = await connect();
    if (!connection.ok) return { ok: false, reason: `cannot reach Codex: ${connection.reason}` };
    try { return await work(connection.value, threadId); }
    catch (error) { return { ok: false, reason: error instanceof Error ? error.message : String(error) }; }
    finally { connection.value.close(); }
  }
  return {
    messages: (session) => ask(session, async (rpc, threadId) => ({ ok: true, value: personMessages(threadId, await itemsOf(rpc, threadId)) })),
    permissions: (session) => ask(session, async (rpc, threadId) => {
      const rights = rightsInLog(fileTail(await logOf(rpc, threadId)));
      return rights.ok ? { ok: true, value: JSON.stringify(rights.value) } : rights;
    }),
    // Desktop shows a thread of the shared server too, but only a terminal can type in it.
    async show(session) {
      const threadId = codexThread(session) ?? session, isShared = await ask(session, async (rpc) => ({ ok: true, value: await isLoaded(rpc, threadId) }));
      return isShared.ok && isShared.value ? { command: `codex resume --remote unix:// ${threadId}` } : { link: `codex://threads/${threadId}` };
    },
    next: (session) => nextChat(session, system(connect)),
  };
}

// This one session, as long as its turn runs. The shared server lists no thread of Desktop, so its log decides. It has no
// name here, because no chat can write to it.
export async function codexAtWork(session: string, connect: Connect = connectDaemon): Promise<Result<LiveSession[]>> {
  const threadId = codexThread(session), connection = await connect();
  if (!connection.ok) return connection;
  try {
    const runs = threadId !== undefined && turnRuns(fileTail(await logOf(connection.value, threadId)));
    return { ok: true, value: runs ? [{ sessionId: session, cwd: "", status: "busy", updatedAt: new Date(), updatedFrom: "startedAt" }] : [] };
  } catch (error) { return { ok: false, reason: error instanceof Error ? error.message : String(error) }; }
  finally { connection.value.close(); }
}

type Row = Record<string, unknown>;

// One answer may hold 2 MB, and single items of real chats had up to 252 KB.
const ITEMS_A_PAGE = 8;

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
