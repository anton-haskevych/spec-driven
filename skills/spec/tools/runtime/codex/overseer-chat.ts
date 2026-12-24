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
      try {
        const read = await connection.value.request("thread/read", { threadId, includeTurns: true });
        if (!read.ok) return read;
        const thread = isRecord(read.value) && read.value.thread;
        if (!isRecord(thread) || thread.id !== threadId || !Array.isArray(thread.turns)) return { ok: false, reason: "Codex answered without this thread's turns" };
        return { ok: true, value: personMessages(threadId, thread.turns) };
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) };
      } finally { connection.value.close(); }
    },
    permissions: async () => ({ ok: false, reason: "Codex chats don't move by themselves yet. The user opens a new chat and types /spec oversee-crew there" }),
    show: (session) => ({ link: `codex://threads/${codexThread(session)}` }),
  };
}

// What another thread or a tool sends is an item of another type. Only the first message may be one our own launch wrote.
function personMessages(threadId: string, turns: readonly unknown[]): PersonMessage[] {
  const messages: PersonMessage[] = [];
  let before = "";
  for (const turn of turns) {
    if (!isRecord(turn) || !Array.isArray(turn.items)) continue;
    // Of a message that came while the turn ran nobody knows the time.
    let at = typeof turn.startedAt === "number" ? turn.startedAt * 1000 : undefined;
    for (const item of turn.items) {
      if (!isRecord(item)) continue;
      if (item.type === "agentMessage" && typeof item.text === "string") before = item.text;
      if (item.type !== "userMessage" || typeof item.id !== "string") continue;
      // Every thread counts its items from one.
      messages.push({ id: `${item.id}@${threadId.slice(-8)}`, text: textOf(item.content), sender: messages.length ? "person" : "unclear", ...(at !== undefined && { at }), ...(before && { before: endOfAnswer(before) }) });
      at = undefined;
    }
  }
  return messages;
}

function textOf(content: unknown): string {
  const texts = Array.isArray(content) ? content.flatMap((part) => isRecord(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []) : [];
  return texts.join("\n") || "[an attachment without text]";
}
