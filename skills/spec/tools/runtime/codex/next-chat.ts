import { existsSync } from "node:fs";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { fileTail } from "../../sessions/usage";
import { sendThrough } from "../gated-send";
import { codexThread, crewId } from "../identity";
import { LOCAL_CODEX } from "../sessions";
import type { StartIdentity, StartLookup, StartOutcome, StartRequest, WorkerHost } from "../worker-host";
import { logOf, rightsInLog } from "./chat-log";
import type { ProbeRpc } from "./probe-rpc";
import { findThread, makeThread, startThread, turnOf } from "./worker-start";
import { assignmentDigest, type WorkerInput } from "./worker-start-native";

// The chat that goes on with a crew. Only the server that has a thread loaded may write to it, and a person's app has to be
// that one, or they can read their overseer and not answer it. So the next chat starts where the old one lives.

export interface NextChatPorts {
  // The shared server.
  connect(): Promise<Result<ProbeRpc>>;
  // A server that ends with the work.
  own<T>(work: (rpc: ProbeRpc) => Promise<Result<T>>): Promise<Result<T>>;
  // Whether this process was started by Codex Desktop.
  isInsideDesktop(): Promise<boolean>;
  open(link: string): Promise<{ ok: boolean; giveBack(): Promise<void> }>;
  opensWithinMs?: number;
}

const OPENS_WITHIN_MS = 20_000;

const notStarted = (reason: string): StartOutcome => ({ kind: "not-started", reason });

export function nextChat(session: string, ports: NextChatPorts): Pick<WorkerHost, "start" | "find"> {
  async function connected<T>(work: (rpc: ProbeRpc) => Promise<T>, failed: (reason: string) => T): Promise<T> {
    const connection = await ports.connect();
    if (!connection.ok) return failed(`cannot reach Codex: ${connection.reason}`);
    try { return await work(connection.value); }
    catch (error) { return failed(error instanceof Error ? error.message : String(error)); }
    finally { connection.value.close(); }
  }
  return {
    start: (request, gate) => connected(async (rpc) => {
      if (await isLoaded(rpc, codexThread(session) ?? session)) return startThread(rpc, request, gate, (id) => storeRights(rpc, id, request));
      if (!await ports.isInsideDesktop()) return notStarted("this chat runs neither in Codex Desktop nor on Codex's shared server, so nobody knows where the next one belongs");
      return startInDesktop(rpc, ports, request, gate);
    }, notStarted),
    find: (start, launcherExited) => connected<StartLookup>((rpc) => findNext(rpc, start, launcherExited), (reason) => ({ kind: "unknown", reason })),
  };
}

export async function isLoaded(rpc: ProbeRpc, threadId: string): Promise<boolean> {
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  const thread = read.ok && isRecord(read.value) && read.value.thread;
  if (!isRecord(thread) || !isRecord(thread.status)) throw Error(read.ok ? "Codex answered without this thread" : read.reason);
  return thread.status.type !== "notLoaded";
}

const LOG_LAGS_MS = 3_000;
const NOTHING_YET = { ok: false, reason: "no log yet" } as const;

// The next chat never gets more than the old one had, also not in its first turn. So they have to stand in its log first,
// where every server of Codex takes them from.
async function storeRights(rpc: ProbeRpc, threadId: string, { permissions = "" }: StartRequest): Promise<void> {
  const update = await rpc.request("thread/settings/update", { threadId, ...JSON.parse(permissions) });
  if (!update.ok) throw Error(`Codex didn't take the rights of this chat: ${update.reason}`);
  const log = await logOf(rpc, threadId), until = Date.now() + LOG_LAGS_MS;
  for (let kept; ; await Bun.sleep(50)) {
    kept = existsSync(log) ? rightsInLog(fileTail(log)) : NOTHING_YET;
    if (kept.ok && JSON.stringify(kept.value) === permissions) return;
    if (kept.ok || Date.now() > until) throw Error("Codex kept other rights than this chat has");
  }
}

async function startInDesktop(rpc: ProbeRpc, ports: NextChatPorts, request: StartRequest, gate: Parameters<WorkerHost["start"]>[1]): Promise<StartOutcome> {
  const { cwd, title, prompt, skill } = request;
  if (!skill) return notStarted("a Codex chat needs the skill file it opens first");
  const made = await ports.own(async (own) => ({ ok: true, value: await makeThread(own, request, (id) => storeRights(own, id, request)) }));
  if (!made.ok) return notStarted(made.reason);
  const id = made.value, input: WorkerInput = [{ type: "text", text: prompt }, { type: "skill", name: "spec", path: skill }];
  const start = { title, cwd, sentAt: new Date().toISOString(), thread: { id, digest: assignmentDigest(input) } };
  // The thread's own id marks the message as ours.
  const sent = await sendThrough(gate, start, () => rpc.request("thread/queue/add", { threadId: id, clientUserMessageId: id, input }));
  if ("refused" in sent) return notStarted(sent.refused);
  // An answer can get lost. Then the queue tells.
  if (!(await sent.reply).ok && !await waiting(rpc, id)) return { kind: "uncertain", reason: "Codex didn't confirm the first message of the new chat" };
  const opened = await ports.open(`codex://threads/${id}`);
  try {
    const firstTurn = opened.ok ? await turnWithin(rpc, start, ports.opensWithinMs ?? OPENS_WITHIN_MS) : undefined;
    if (firstTurn) return { kind: "started", worker: { id: crewId({ id, source: LOCAL_CODEX }), sessionId: id, firstTurn } };
  } finally { await opened.giveBack(); }
  return await takeBack(rpc, id) === "taken" ? notStarted("Codex Desktop didn't open the new chat") : { kind: "uncertain", reason: "Codex Desktop may still open it" };
}

async function turnWithin(rpc: ProbeRpc, start: StartIdentity, ms: number): Promise<string | undefined> {
  for (const until = Date.now() + ms; ; await Bun.sleep(Math.min(250, ms))) {
    const turn = await turnOf(rpc, start);
    if (turn || Date.now() > until) return turn;
  }
}

async function findNext(rpc: ProbeRpc, start: StartIdentity, launcherExited: boolean): Promise<StartLookup> {
  const found = await findThread(rpc, start, false);
  if (found.kind === "found" || !launcherExited || !start.thread) return found;
  // Its sender can't open it any more. Without its message it never starts.
  return await takeBack(rpc, start.thread.id) === "taken" ? { kind: "absent" } : findThread(rpc, start, true);
}

// Whoever took a message out of the queue knows that no server has it.
async function takeBack(rpc: ProbeRpc, threadId: string): Promise<"taken" | "unknown"> {
  const ours = await waiting(rpc, threadId);
  if (!ours) return "unknown";
  const answer = await rpc.request("thread/queue/delete", { threadId, queuedSubmissionId: ours.id });
  return answer.ok && isRecord(answer.value) && answer.value.deleted === true ? "taken" : "unknown";
}

async function waiting(rpc: ProbeRpc, threadId: string): Promise<Record<string, unknown> | undefined> {
  const list = await rpc.request("thread/queue/list", { threadId });
  const queued = list.ok && isRecord(list.value) && Array.isArray(list.value.data) ? list.value.data.filter(isRecord) : [];
  return queued.find(({ clientUserMessageId }) => clientUserMessageId === threadId);
}
