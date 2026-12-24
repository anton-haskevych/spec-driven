import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import type { Assignment, KnownWorker } from "../worker-host";
import { nativeRoot, PAGE_SIZE } from "./decode";
import type { ProbeRpc } from "./probe-rpc";
import { scanWorkerPages, workerToken } from "./worker-pages";
import { assignmentDigest } from "./worker-start-native";

export interface Turn { id: string; status: string; unfinished: boolean }

export const threadOf = (worker: string) => worker.replace(/^codex-/, "");

export async function threadTurns(rpc: ProbeRpc, threadId: string): Promise<Turn[]> {
  const turns: Turn[] = [];
  await scanWorkerPages(async cursor => {
    const reply = await rpc.request("thread/turns/list", { threadId, limit: PAGE_SIZE,
      sortDirection: "desc", ...(cursor && { cursor }) });
    if (!reply.ok) throw Error("worker turn unavailable: " + reply.reason);
    return reply.value;
  }, PAGE_SIZE, row => {
    const { id, status } = row;
    const ended = status === "failed" || status === "interrupted" || (status === "completed" && row.error == null);
    const running = !turns.length && status === "inProgress" && row.error == null;
    if (!workerToken(id) || (!ended && !running))
      throw Error("Worker turn unverified. Preserve the original assignment.");
    turns.push({ id, status, unfinished: status === "interrupted" && row.completedAt === null });
    return id;
  });
  return turns;
}

// Newest first. The oldest one has to be the turn our first message started.
export async function assignmentTurns(rpc: ProbeRpc, { id, assignment }: KnownWorker): Promise<[Turn, ...Turn[]]> {
  const [last, ...earlier] = await threadTurns(rpc, threadOf(id));
  if (!last) throw Error("the thread has no turn");
  if (assignment && (earlier.at(-1) ?? last).id !== assignment.firstTurn) throw Error("Worker turn changed. Preserve the original assignment.");
  return [last, ...earlier];
}

// The thread itself, once it proves that it is this worker.
export async function workerThread(rpc: ProbeRpc, { id, title, assignment }: KnownWorker) {
  const threadId = threadOf(id);
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  if (!read.ok) throw Error(read.reason);
  const thread = isRecord(read.value) && read.value.thread;
  if (!isRecord(thread) || !nativeRoot(thread) || thread.id !== threadId || thread.name !== title || typeof thread.cwd !== "string"
    || (assignment && thread.cwd !== assignment.cwd) || !isRecord(thread.status)) throw Error("the thread no longer matches this launch");
  const { type, activeFlags } = thread.status;
  return { id: threadId, cwd: thread.cwd, status: String(type), flags: Array.isArray(activeFlags) ? activeFlags.map(String) : [] };
}

function matchesMessage(content: unknown, input: unknown) {
  if (!Array.isArray(content) || content.length !== 2 || !isRecord(content[0])) return false;
  const { textElements, text_elements, ...text } = content[0];
  return [textElements, text_elements].every(v => v === undefined || isDeepStrictEqual(v, []))
    && isDeepStrictEqual([text, content[1]], input);
}

export function checkAssignment(content: unknown, { words, revision, headline, accepts }: Assignment) {
  const [message, skill] = Array.isArray(content) ? content : [];
  const text = isRecord(message) && message.text;
  if (typeof text !== "string" || !isRecord(skill) || typeof skill.path !== "string"
    || !skill.path.endsWith("/skills/spec/SKILL.md")
    || !matchesMessage(content, [{ type: "text", text }, { type: "skill", name: "spec", path: skill.path }])
    || !text.startsWith("Assigned crew member. Use the ordinary crew section in native-entry.md.\nRequest: " + words.join(" ")
      + "\nExpected package revision: " + revision + "\n")
    || text.split("\n")[4] !== headline)
    throw Error("original worker assignment changed");
  if (!accepts(assignmentDigest([{ type: "text", text }, { type: "skill", name: "spec", path: skill.path }])))
    throw Error("original worker input changed");
}

async function firstInput(rpc: ProbeRpc, threadId: string, turnId: string) {
  const page = await rpc.request("thread/items/list", { threadId, turnId, limit: 1, sortDirection: "asc" });
  if (!page.ok) throw Error(page.reason);
  const data = isRecord(page.value) && page.value.data;
  const row = Array.isArray(data) && data.length === 1 && data[0];
  if (!isRecord(row) || row.turnId !== turnId || !isRecord(row.item)) throw Error("Missing worker turn input");
  return row.item;
}

// The thread, once its first message proves that it is this assignment.
export async function assignedThread(rpc: ProbeRpc, worker: KnownWorker) {
  const { assignment } = worker;
  if (!assignment) throw Error("Missing original worker assignment");
  const thread = await workerThread(rpc, worker);
  const original = await firstInput(rpc, thread.id, assignment.firstTurn);
  if (original.type !== "userMessage") throw Error("Missing original worker assignment");
  checkAssignment(original.content, assignment);
  return thread;
}
