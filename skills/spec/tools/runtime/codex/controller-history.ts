import { isRecord } from "../../core/frontmatter";
import { nativeRoot } from "./decode";
import type { ProbeRpc } from "./probe-rpc";

export async function codexHistory(rpc: ProbeRpc, owner: string, root: string) {
  if (!owner.startsWith("codex-")) return;
  const threadId = owner.slice(6);
  const result = await rpc.request("thread/read", { threadId, includeTurns: true });
  if (!result.ok || !isRecord(result.value)) return;
  const thread = result.value.thread;
  if (!isRecord(thread) || thread.id !== threadId || thread.cwd !== root || !nativeRoot(thread) || !Array.isArray(thread.turns)) return;
  const messages: string[] = [];
  for (const turn of thread.turns) {
    if (!isRecord(turn) || !Array.isArray(turn.items)) continue;
    for (const item of turn.items) {
      if (!isRecord(item)) continue;
      if (item.type === "agentMessage" && typeof item.text === "string") messages.push("assistant · " + item.text);
      if (item.type === "userMessage" && Array.isArray(item.content)) for (const part of item.content)
        if (isRecord(part) && part.type === "text" && typeof part.text === "string") messages.push("user · " + part.text);
    }
  }
  return messages;
}
