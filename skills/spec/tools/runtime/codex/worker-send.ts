import { isDeepStrictEqual } from "node:util";
import { digest } from "../../core/digest";
import { isRecord } from "../../core/frontmatter";
import { sendThrough } from "../gated-send";
import type { KnownWorker, Message, SendAttempt, SendGate, SendLookup, SendOutcome } from "../worker-host";
import { assignmentTurns, workerThread, type Turn } from "./ordinary-history";
import type { ProbeRpc } from "./probe-rpc";
import { assignedThread } from "./worker-handoff";
import { inputDigest, inputHistory } from "./worker-inputs";
import { workerToken } from "./worker-pages";

const idsOf = (turns: readonly Turn[]) => digest(turns.map(turn => turn.id));

// Loads a stopped thread, so a new turn can start in it.
async function idleThread(rpc: ProbeRpc, worker: KnownWorker, [last]: readonly [Turn, ...Turn[]], status: string, threadId: string) {
  if (last.unfinished || last.status === "inProgress" || (status !== "idle" && status !== "notLoaded")) throw Error("Check the worker's current turn before resuming");
  if (status === "idle") return;
  const opened = await rpc.request("thread/resume", { threadId, excludeTurns: true });
  if (!opened.ok) throw Error(opened.reason);
  if ((await workerThread(rpc, worker)).status !== "idle") throw Error("Worker did not resume idle");
}

export async function sendToThread(rpc: ProbeRpc, worker: KnownWorker, { text, resume, skill }: Message, gate: SendGate<SendAttempt>): Promise<SendOutcome> {
  const turns = await assignmentTurns(rpc, worker);
  const [last] = turns;
  const { id: threadId, status } = await assignedThread(rpc, worker);
  if (resume) await idleThread(rpc, worker, turns, status, threadId);
  else if (status !== "active" || last.status !== "inProgress") throw Error("No active turn to steer. Check the worker's last reply and claim before resuming.");
  const boundary = digest(resume ? [] : await inputHistory(rpc, threadId, last.id));
  const content = [{ type: "text", text: "Your crew overseer sent this message within the existing assignment and approvals.\n" + text },
    ...(skill ? [{ type: "skill", name: "spec", path: skill }] : [])];
  const input = inputDigest(content);
  if (!input || !isDeepStrictEqual(turns, await assignmentTurns(rpc, worker))) throw Error("Worker turn changed before delivery");
  const sent = await sendThrough(gate, { resume, turns: idsOf(turns), boundary, input }, () => resume
    ? rpc.request("turn/start", { threadId, input: content }) : rpc.request("turn/steer", { threadId, input: content, expectedTurnId: last.id }));
  if ("refused" in sent) return { kind: "not-delivered", reason: sent.refused };
  const reply = await sent.reply.catch(error => ({ ok: false as const, reason: String(error) }));
  const ack = reply.ok && isRecord(reply.value) && reply.value;
  const turn = ack && (resume ? isRecord(ack.turn) && ack.turn.id : ack.turnId);
  if (workerToken(turn) && (resume ? turns.every(({ id }) => id !== turn) : turn === last.id)) return { kind: "delivered", turn };
  return { kind: "uncertain", reason: reply.ok ? "Codex named another turn" : reply.reason };
}

// Finding nothing proves nothing here: the server may still run a request whose sender died.
export async function findInThread(rpc: ProbeRpc, worker: KnownWorker, attempt: SendAttempt): Promise<SendLookup> {
  const unknown = (reason: string) => ({ kind: "unknown", reason } as const);
  const turns = await assignmentTurns(rpc, worker);
  const [last, ...earlier] = turns;
  const { id, status } = await assignedThread(rpc, worker);
  if (!["idle", "active", "notLoaded"].includes(status) || last.unfinished) return unknown("its last turn is not settled");
  if (idsOf(attempt.resume ? earlier : turns) !== attempt.turns || (attempt.accepted && attempt.accepted !== last.id)) return unknown("its turns are not the ones the message was sent to");
  const history = await inputHistory(rpc, id, last.id);
  if ((attempt.resume && history.length !== 1) || digest(history.slice(0, -1)) !== attempt.boundary || history.at(-1)?.fingerprint !== attempt.input)
    return unknown("its history does not show the message");
  return isDeepStrictEqual(turns, await assignmentTurns(rpc, worker)) ? { kind: "found" } : unknown("its turns changed");
}
