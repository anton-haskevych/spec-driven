import { isRecord } from "../../core/frontmatter";
import { PAGE_SIZE } from "./decode";
import type { WorkerHistory } from "./worker-activity";
import { scanWorkerPages, workerToken as token } from "./worker-pages";

export function desktopDelivery(item: Record<string, unknown>) {
  return item.type === "functionCallOutput" && item.namespace === "codex_app" && item.name === "send_message_to_thread"
    && typeof item.output === "string" && item.output.trim().startsWith("<codex_delegation>")
    && item.output.trim().endsWith("</codex_delegation>")
    && typeof item.startedAtMs === "number" && Number.isSafeInteger(item.startedAtMs) && item.startedAtMs >= 0
    && typeof item.completedAtMs === "number" && Number.isSafeInteger(item.completedAtMs) && item.completedAtMs >= item.startedAtMs;
}

// Everything one turn holds, newest first. `first` checks the message it began with.
export async function turnItems(read: WorkerHistory, { threadId, turnId }: { threadId: string; turnId: string }, signal: AbortSignal, first?: (content: unknown) => void) {
  let inputs = 0;
  let input: { id: string; content: unknown } | undefined;
  let oldest: string | undefined;
  let final: string | undefined;
  let unphased: string | undefined;
  const actions: Record<string, unknown>[] = [];
  await scanWorkerPages(async cursor => {
    const page = await read({ method: "thread/items/list", threadId, turnId, limit: PAGE_SIZE, sortDirection: "desc", ...(cursor && { cursor }) }, signal);
    if (!page.ok) throw Error("worker read unavailable");
    return page.value;
  }, PAGE_SIZE, ({ turnId: turn, item }) => {
    if (turn !== turnId || !isRecord(item) || !token(item.type) || !token(item.id)) throw Error("invalid worker item");
    oldest = item.id;
    if (item.type === "agentMessage") {
      if (typeof item.text !== "string") throw Error("invalid agent message");
      if (item.phase === "final_answer") final ??= item.text;
      else if (item.phase == null) unphased ??= item.text;
      else if (item.phase !== "commentary") throw Error("unknown agent message phase");
    } else if (item.type === "userMessage" || desktopDelivery(item)) {
      inputs++;
      input = { id: item.id, content: item.type === "userMessage" ? item.content : undefined };
    } else if (item.type !== "reasoning") actions.push(structuredClone(item));
    return item.id;
  });
  if (!input || oldest !== input.id) throw Error("missing original assignment");
  first?.(input.content);
  return { inputs, actions, text: final ?? unphased };
}
