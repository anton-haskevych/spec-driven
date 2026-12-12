import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Env } from "../../core/env";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { systemAsyncRunner, type AsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { checkoutPath, terminalWord } from "../../launch/request";
import { sameSession, sameSource } from "../identity";
import { resolveIdentity } from "../resolve-identity";
import { nativeRoot, codexSession } from "./decode";
import { readCodexInstallation, type CodexInstallationReader } from "./installation";
import type { InstalledSelection } from "./installed-selection";
import { connectPickup } from "./pickup-native";
import { socketInstance } from "./writer-instance";
import { localDaemon } from "./probe";
import type { ProbeRpc } from "./probe-rpc";
import { selectedSkill, type WriterSelectionSession } from "./writer-selection";

type Bootstrap = Omit<InstalledSelection, "read">;
type CaptureRequest = Bootstrap | (Omit<Bootstrap, "executionPath"> & { restart: "question" | "reply" });
interface Deps {
  env: Env;
  runner: AsyncRunner;
  connect: typeof connectPickup;
  catalog?: CodexInstallationReader;
}

interface ActiveCapture {
  selectionId: string;
  refresh(signal?: AbortSignal): Promise<Result<WriterSelectionSession>>;
}

interface CapturedInput extends ActiveCapture {
  peerBinding?: string;
  executionPath: string;
  binding: string;
  originalTurn: string;
  matchesRequest(request: string): boolean;
  matchesQuestion(question: string): boolean;
  matchesAnswer(answer: string): boolean;
}

const unavailable = { ok: false, reason: "cannot verify the active Codex skill and package for this turn" } as const;

function token(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && terminalWord(value) && value.trim() === value;
}

const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function replyTo(items: unknown[], turn: Record<string, unknown>) {
  const question = items.at(-1);
  if (!isRecord(question) || question.type !== "agentMessage" || question.phase !== "final_answer"
    || !token(question.id) || typeof question.text !== "string" || !token(turn.id) || !Array.isArray(turn.items)
    || items.slice(0, -1).some(item => isRecord(item) && item.type === "agentMessage" && item.phase === "final_answer")) return;
  const [message, ...rest] = turn.items;
  if (!isRecord(message) || message.type !== "userMessage" || !token(message.id)
    || !Array.isArray(message.content) || message.content.length !== 1
    || rest.some(item => !isRecord(item) || item.type === "userMessage" || item.id === message.id)) return;
  const [input] = message.content;
  if (!isRecord(input) || input.type !== "text" || typeof input.text !== "string") return;
  for (const spans of [input.textElements, input.text_elements])
    if (spans !== undefined && (!Array.isArray(spans) || spans.length)) return;
  return { turnId: turn.id, messageId: message.id, questionId: question.id,
    questionHash: digest(question.text), answerHash: digest(input.text) };
}

function requestOf(value: unknown, input: CaptureRequest, root: string) {
  const { expectedOwn: { id: threadId }, cwd } = input;
  const session = codexSession(value, threadId, LOCAL_CODEX, new Date().toISOString());
  if (!session.ok || session.value.cwd !== cwd || session.value.status !== "busy" || session.value.attention
    || !isRecord(value) || !isRecord(value.thread)) return;
  const thread = value.thread;
  if (!nativeRoot(thread)
    || !Array.isArray(thread.turns)) return;
  const turn = thread.turns.at(-1);
  if (!isRecord(turn) || !token(turn.id) || turn.status !== "inProgress" || !Array.isArray(turn.items)
    || thread.turns.slice(0, -1).some(t => !isRecord(t) || t.id === turn.id || t.status === "inProgress")) return;
  const replying = "restart" in input && input.restart === "reply";
  const selected = replying ? thread.turns.at(-2) : turn;
  if (!isRecord(selected) || !token(selected.id) || !Array.isArray(selected.items)
    || (replying && (selected.status !== "completed" || thread.turns.slice(0, -2).some(t => t.id === selected.id)))) return;
  const [message, ...remaining] = selected.items;
  if (!isRecord(message) || message.type !== "userMessage" || !token(message.id)
    || remaining.some(item => !isRecord(item) || item.type === "userMessage" || item.id === message.id)
    || !Array.isArray(message.content)) return;
  const executionPath = selectedSkill(message.content, root);
  if (!executionPath || ("executionPath" in input && executionPath !== input.executionPath)) return;
  const item = message.content.find(entry => entry.type === "skill");
  const skill = { type: "skill", name: item.name, path: executionPath };
  const text = message.content.find(entry => entry.type === "text");
  const plain = message.content.length === 2 && text && [text.textElements, text.text_elements].every(
    spans => spans === undefined || (Array.isArray(spans) && !spans.length));
  const reply = replying ? replyTo(selected.items, turn) : undefined;
  if (replying && !reply) return;
  return { digest: digest(message.content), requestHash: plain ? digest(text.text) : undefined,
    observed: { threadId, cwd, turnId: selected.id, messageId: message.id, skill }, reply };
}

async function active(rpc: ProbeRpc, input: CaptureRequest, root: string, signal: AbortSignal) {
  const threadId = input.expectedOwn.id;
  const thread = await rpc.request("thread/read", { threadId, includeTurns: true });
  if (!thread.ok || signal.aborted) return;
  const request = requestOf(thread.value, input, root);
  if (!request) return;
  const limit = request.reply ? 2 : 1;
  const latest = await rpc.request("thread/turns/list", { threadId, sortDirection: "desc", limit });
  if (!latest.ok || signal.aborted || !isRecord(latest.value) || !Array.isArray(latest.value.data)
    || latest.value.data.length !== limit) return;
  const [turn, prior] = latest.value.data;
  if (request.reply && (!isRecord(prior) || prior.id !== request.observed.turnId || prior.status !== "completed")) return;
  if (isRecord(turn) && turn.id === (request.reply?.turnId ?? request.observed.turnId) && turn.status === "inProgress") return request;
}

async function observe(input: CaptureRequest, deps: Deps, signal: AbortSignal, endpoint?: string) {
  const { cwd, expectedOwn, revision } = input;
  const own = () => {
    const id = resolveIdentity({ env: deps.env, sources: [LOCAL_CODEX] });
    return !signal.aborted && !deps.env.CODEX_HOME && id.ok && sameSession(id.value, expectedOwn);
  };
  if (!own() || !token(expectedOwn.id) || !checkoutPath(cwd)
    || !/^sha256:[a-f0-9]{64}$/.test(revision)) return;
  const root = realpathSync(join(import.meta.dir, "../../../../.."));
  return inspectTurn(input, deps, signal, root, own, endpoint);
}

async function inspectTurn(input: CaptureRequest, deps: Deps, signal: AbortSignal, root: string, own: () => boolean, endpoint?: string) {
  const { cwd, revision } = input;
  const daemon = await localDaemon(deps.runner);
  if (!daemon.ok || !own() || (endpoint && daemon.value.socketPath !== endpoint)) return;
  const socket = deps.connect === connectPickup ? socketInstance(daemon.value.socketPath) : undefined;
  const connected = await deps.connect(daemon.value.socketPath);
  if (!connected.ok) return;
  const rpc = connected.value;
  const close = () => rpc.close();
  if (signal.aborted) { close(); return; }
  signal.addEventListener("abort", close, { once: true });
  try {
    if (!own()) return;
    const before = await active(rpc, input, root, signal);
    if (!before || !own()) return;
    const installation = await readCodexInstallation({ cwd, source: LOCAL_CODEX, revision, skillPath: before.observed.skill.path }, deps.catalog ?? {
      source: LOCAL_CODEX, request: (method, params) => rpc.request(method, params),
    }, signal);
    if (!installation.ok || installation.value.root !== root || !own()) return;
    const after = await active(rpc, input, root, signal);
    if (!after || !isDeepStrictEqual(before, after) || !own()) return;
    const latest = await localDaemon(deps.runner);
    if (!latest.ok || !isDeepStrictEqual(daemon.value, latest.value) || !own()) return;
    if (socket && !isDeepStrictEqual(socket, socketInstance(daemon.value.socketPath))) return;
    return { ...after, daemon: daemon.value, installation: installation.value, socket };
  } finally {
    signal.removeEventListener("abort", close);
    if (!signal.aborted) close();
  }
}

async function read(input: CaptureRequest, deps: Deps, cancel?: AbortSignal, endpoint?: string) {
  const deadline = AbortSignal.timeout(5_000);
  const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
  const expired = Promise.withResolvers<undefined>();
  const abort = () => expired.resolve(undefined);
  signal.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([observe(input, deps, signal, endpoint), expired.promise]);
  } catch { return; }
  finally { signal.removeEventListener("abort", abort); }
}

const native: Deps = { env: process.env, runner: systemAsyncRunner, connect: connectPickup };

export async function observePeerTurn(request: Omit<Bootstrap, "executionPath">, root: string, reply: boolean,
  catalog?: CodexInstallationReader) {
  const signal = AbortSignal.timeout(5000);
  const valid = () => !signal.aborted && !process.env.CODEX_HOME && sameSource(request.expectedOwn.source, LOCAL_CODEX);
  if (!valid() || !token(request.expectedOwn.id) || !checkoutPath(request.cwd)) return;
  const observed = await inspectTurn({ ...request, restart: reply ? "reply" : "question" }, { ...native, catalog }, signal, root, valid);
  if (observed?.socket && valid()) return {
    selectionId: observed.reply?.turnId ?? observed.observed.turnId, binding: digest(observed),
  };
}

export function captureActiveCodex(request: Bootstrap, signal?: AbortSignal, deps: Deps = native): Promise<Result<ActiveCapture>> {
  const { cwd, executionPath, revision: expected, expectedOwn } = request;
  const input = { cwd, executionPath, revision: expected, expectedOwn: structuredClone(expectedOwn) };
  return capture(input, signal, deps);
}

export function captureRestartCodex(request: Omit<Bootstrap, "executionPath">, restart: "question" | "reply",
  catalog?: CodexInstallationReader) {
  return capture({ ...structuredClone(request), restart }, undefined, { ...native, catalog });
}

async function capture(input: CaptureRequest, signal: AbortSignal | undefined, deps: Deps): Promise<Result<CapturedInput>> {
  const pin = await read(input, deps, signal);
  if (!pin) return unavailable;
  const { observed, reply, installation: { root, version, revision } } = pin;
  const selectionId = reply?.turnId ?? observed.turnId;
  const restartReply = reply && { turnId: reply.turnId, messageId: reply.messageId, questionId: reply.questionId };
  return { ok: true, value: {
    selectionId, executionPath: observed.skill.path,
    ...(pin.socket && { peerBinding: digest(pin) }),
    binding: digest([pin.daemon, pin.installation, observed, pin.digest]),
    originalTurn: observed.turnId,
    matchesRequest: request => pin.requestHash === digest(request),
    matchesQuestion: question => reply?.questionHash === digest(question),
    matchesAnswer: answer => reply?.answerHash === digest(answer),
    async refresh(cancel) {
      const fresh = await read(input, deps, cancel, pin.daemon.socketPath);
      if (!fresh || !isDeepStrictEqual(fresh, pin)) return unavailable;
      const ref = { source: { ...LOCAL_CODEX }, id: observed.threadId };
      const cwd = observed.cwd;
      return { ok: true, value: {
        ref, cwd, active: { kind: "codex-skill", turn: { id: selectionId, status: "inProgress" } },
        receipts: [{ kind: "codex-skill", ref, cwd, observed: structuredClone({ ...observed, ...(restartReply && { restartReply }) }),
          assetsAtLoad: { root, version, revision } }],
      } };
    },
  } };
}
