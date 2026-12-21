import { isRecord } from "../../core/frontmatter";
import { digest } from "../../crew/wait-state";
import { PAGE_SIZE } from "./decode";
import { desktopDelivery } from "./worker-observe";
import { scanWorkerPages, workerToken } from "./worker-pages";
import type { ProbeRpc } from "./probe-rpc";

export function inputDigest(content: unknown) {
  if (!Array.isArray(content) || !isRecord(content[0]) || content.length > 2) return;
  const { type, text, textElements, text_elements, ...rest } = content[0];
  if (type !== "text" || typeof text !== "string" || Object.keys(rest).length
    || [textElements, text_elements].some(v => v !== undefined && (!Array.isArray(v) || v.length))) return;
  const skill = content[1];
  if (content.length === 2 && (!isRecord(skill) || skill.type !== "skill" || skill.name !== "spec"
    || typeof skill.path !== "string" || Object.keys(skill).length !== 3)) return;
  return digest([text, skill?.path]);
}

export async function inputHistory(rpc: ProbeRpc, threadId: string, turnId: string) {
  const inputs: { id: string; fingerprint?: string }[] = [];
  let first = true;
  await scanWorkerPages(async cursor => {
    const result = await rpc.request("thread/items/list", { threadId, turnId, limit: PAGE_SIZE, sortDirection: "asc", ...(cursor && { cursor }) });
    if (!result.ok) throw Error(result.reason);
    return result.value;
  }, PAGE_SIZE, row => {
    const item = row.item;
    if (row.turnId !== turnId || !isRecord(item) || !workerToken(item.id) || !workerToken(item.type))
      throw Error("Invalid worker history");
    if (item.type === "userMessage") inputs.push({ id: item.id, fingerprint: inputDigest(item.content) });
    else if (desktopDelivery(item)) inputs.push({ id: item.id });
    else if (first) throw Error("Missing initial worker input");
    first = false;
    return item.id;
  });
  if (!inputs.length) throw Error("Empty worker history");
  return inputs;
}
