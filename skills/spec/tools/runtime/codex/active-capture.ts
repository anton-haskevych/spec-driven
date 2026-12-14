import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { systemAsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { PendingInteractiveLaunch } from "../../launch/managed-terminal-state";
import type { NumberedTurn } from "../../launch/numbered-choice";
import { checkoutPath } from "../../launch/request";
import { launchTitle } from "../../launch/title";
import { sameSource } from "../identity";
import { type CodexInstallationReader } from "./installation";
import { launchPrompt } from "./launch";
import { connectPickup } from "./pickup-native";
import { matchesMessage } from "./terminal-proof";
import { type WriterSelectionSession } from "./writer-selection";
import { digest, token, plainReply, replyTo, requestOf, selectedMessage, type Bootstrap, type CaptureRequest, type CompletedLauncher, type History } from "./active-turn";
import { read, inspectTurn, type Deps } from "./active-observation";

interface ActiveCapture {
  selectionId: string;
  refresh(signal?: AbortSignal): Promise<Result<WriterSelectionSession>>;
}

interface CapturedInput extends ActiveCapture {
  completedBoardApproval(spec: string, question: string): Promise<BoardApproval | undefined>;
  choiceBinding?: string;
  decisionBindings?: readonly string[];
  priorApproval(entryTurn: string, answer: string, pinMessages?: true): Promise<PriorApproval | undefined>;
  peerBinding?: string;
  executionPath: string;
  binding: string;
  originalTurn: string;
  matchesRequest(request: string): boolean;
  matchesQuestion(question: string): boolean;
  matchesAnswer(answer: string): boolean;
  readReply?(): Promise<string | undefined>;
}

interface BoardApproval {
  binding: string;
  originalTurn: string;
  receipts: WriterSelectionSession["receipts"];
}

interface PriorApproval {
  messages?: { question: string; answer: string };
  requestHash: string;
  questionHash: string;
  turnId: string;
  replyId: string;
  executionPath: string;
  binding: string;
}

const unavailable = { ok: false, reason: "cannot verify the active Codex skill and package for this turn" } as const;

const native: Deps = { env: process.env, runner: systemAsyncRunner, connect: connectPickup };

export async function observeLaunchedPeer(attempt: PendingInteractiveLaunch, endpoint: string, signal: AbortSignal,
  catalog?: CodexInstallationReader) {
  const { observed, target } = attempt;
  if (!observed || target.mode !== "execute" || !sameSource(observed.ref.source, LOCAL_CODEX)) return;
  const { cwd, spec, phase, installation: { root, revision, skill } } = target;
  const valid = () => !signal.aborted && !process.env.CODEX_HOME;
  if (!valid() || !token(observed.ref.id) || !checkoutPath(cwd) || root !== realpathSync(join(import.meta.dir, "../../../../.."))) return;
  const pin = await inspectTurn({ cwd, expectedOwn: observed.ref, revision, restart: "question",
    firstLaunch: launchTitle(spec, target.mode, phase),
    history(thread) {
      const turn = Array.isArray(thread.turns) && thread.turns[0];
      const item = isRecord(turn) && Array.isArray(turn.items) && turn.items[0];
      return isRecord(item) && matchesMessage(item.content, [
        { type: "text", text: launchPrompt(target) }, { type: "skill", name: "spec", path: skill },
      ]);
    },
  }, { ...native, catalog }, signal, { root, own: valid, endpoint });
  if (valid() && pin?.socket && pin.observed.turnId === observed.firstTurn) return selection(pin);
}

export async function observePeerTurn(request: Omit<Bootstrap, "executionPath">, root: string, reply: boolean,
  catalog?: CodexInstallationReader, approved?: { request: string; question?: string; answer?: string; completedLauncher?: CompletedLauncher; numbered?: NumberedTurn }) {
  const signal = AbortSignal.timeout(5000);
  const valid = () => !signal.aborted && !process.env.CODEX_HOME && sameSource(request.expectedOwn.source, LOCAL_CODEX);
  if (!valid() || !token(request.expectedOwn.id) || !checkoutPath(request.cwd)) return;
  const observed = await inspectTurn({ ...request, restart: reply ? "reply" : "question",
    completedLauncher: approved?.completedLauncher, numbered: approved?.numbered }, { ...native, catalog }, signal, { root, own: valid });
  if (approved && (observed?.requestHash !== digest(approved.request) || (observed.reply
    ? !approved.question || !approved.answer || observed.reply.questionHash !== digest(approved.question)
      || observed.reply.answerHash !== digest(approved.answer)
    : approved.question !== undefined || approved.answer !== undefined))) return;
  if (!observed?.socket || !valid()) return;
  const { idle, unloaded, ...pin } = observed;
  return { selectionId: pin.reply?.turnId ?? pin.observed.turnId, binding: digest(pin),
    ...(unloaded ? { unloaded: true } : approved && { session: selection(observed), idle: !!idle }) };
}

export function captureActiveCodex(request: Bootstrap, signal?: AbortSignal, deps: Deps = native): Promise<Result<ActiveCapture>> {
  const { cwd, executionPath, revision: expected, expectedOwn } = request;
  const input = { cwd, executionPath, revision: expected, expectedOwn: structuredClone(expectedOwn) };
  return capture(input, signal, deps);
}

export function captureRestartCodex(request: Omit<Bootstrap, "executionPath">, restart: "question" | "reply",
  catalog?: CodexInstallationReader, firstLaunch?: string, history?: History, numbered?: NumberedTurn) {
  const { cwd, expectedOwn, revision } = request;
  return capture({ cwd, expectedOwn: structuredClone(expectedOwn), revision, restart, ...(firstLaunch && { firstLaunch }), history, numbered },
    undefined, { ...native, catalog });
}

type CapturePin = NonNullable<Awaited<ReturnType<typeof inspectTurn>>>;

function receipts({ observed, reply, installation: { root, version, revision } }: CapturePin): WriterSelectionSession["receipts"] {
  const restartReply = reply && { turnId: reply.turnId, messageId: reply.messageId, questionId: reply.questionId };
  const ref = { source: { ...LOCAL_CODEX }, id: observed.threadId };
  return [{ kind: "codex-skill", ref, cwd: observed.cwd, observed: structuredClone({ ...observed, ...(restartReply && { restartReply }) }),
    assetsAtLoad: { root, version, revision } }];
}

function selection(pin: CapturePin): WriterSelectionSession {
  const { observed, reply } = pin;
  const selectionId = reply?.turnId ?? observed.turnId;
  const ref = { source: { ...LOCAL_CODEX }, id: observed.threadId };
  const cwd = observed.cwd;
  return {
    ref, cwd, ...(!pin.idle && { active: { kind: "codex-skill" as const, turn: { id: selectionId, status: "inProgress" } } }),
    receipts: receipts(pin),
  };
}

function completedBoardApproval(turns: unknown[], input: CaptureRequest, pin: CapturePin, target: { spec: string; question: string }) {
  if (!turns.every(isRecord) || new Set(turns.map(turn => turn.id)).size !== turns.length) return;
  const end = turns.findIndex(turn => turn.id === pin.observed.turnId);
  const { root } = pin.installation;
  let result: BoardApproval | undefined;
  for (let i = 0; i + 1 < end; i++) {
    const request = turns[i]!;
    const response = turns[i + 1]!;
    if (request.status !== "completed" || response.status !== "completed" || !Array.isArray(request.items)) continue;
    const reply = replyTo(request.items, response);
    if (!reply || reply.questionHash !== digest(target.question)) continue;
    const prior = selectedMessage(request, input, root);
    if (!prior || result || reply.answerHash !== digest("Yes, update this plan")) return;
    const path = prior.observed.skill.path;
    const canonical = path === join(root, "skills/spec/SKILL.md");
    if ((!canonical && path !== join(root, "skills/spec-update/SKILL.md"))
      || prior.requestHash !== digest((canonical ? "update " : "") + target.spec)) return;
    result = {
      originalTurn: prior.observed.turnId, binding: digest([pin.daemon, pin.installation, prior.observed, prior.digest]),
      receipts: receipts({ ...pin, ...prior, reply }),
    };
  }
  return result;
}

export async function capture(input: CaptureRequest, signal: AbortSignal | undefined, deps: Deps): Promise<Result<CapturedInput>> {
  const pin = await read(input, deps, signal);
  if (!pin) return unavailable;
  const { observed, reply } = pin;
  const selectionId = reply?.turnId ?? observed.turnId;
  return { ok: true, value: {
    selectionId, executionPath: observed.skill.path,
    ...(pin.numbered && { choiceBinding: digest(pin.numbered.choice) }),
    ...(pin.numbered?.decisionBindings && { decisionBindings: pin.numbered.decisionBindings }),
    ...(pin.socket && { peerBinding: digest(pin) }),
    binding: digest([pin.daemon, pin.installation, observed, pin.digest]),
    originalTurn: observed.turnId,
    matchesRequest: request => pin.requestHash === digest(request),
    matchesQuestion: question => reply?.questionHash === digest(question),
    matchesAnswer: answer => reply?.answerHash === digest(answer),
    readReply: () => readReply(pin, deps),
    async completedBoardApproval(spec, question) {
      const connection = await deps.connect(pin.daemon.socketPath);
      if (!connection.ok) return;
      try {
        const response = await connection.value.request("thread/read", { threadId: observed.threadId, includeTurns: true });
        if (!response.ok || !isRecord(response.value) || !isRecord(response.value.thread)) return;
        const active = requestOf(response.value, input, pin.installation.root);
        const { turns } = response.value.thread;
        if (Array.isArray(turns) && isDeepStrictEqual(active, { digest: pin.digest, requestHash: pin.requestHash, observed, reply }))
          return completedBoardApproval(turns, input, pin, { spec, question });
      } finally { connection.value.close(); }
    },
    priorApproval: (entry, answer, pinMessages) => priorApproval({ pin, input, deps }, entry, answer, pinMessages),
    async refresh(cancel) {
      const fresh = await read(input, deps, cancel, pin.daemon.socketPath);
      if (!fresh || !isDeepStrictEqual(fresh, pin)) return unavailable;
      return { ok: true, value: selection(pin) };
    },
  } };
}

async function priorApproval(scope: { pin: CapturePin; input: CaptureRequest; deps: Deps },
  entryTurn: string, answer: string, pinMessages?: true) {
  const { pin, deps, input } = scope;
  const { observed, reply } = pin;
  const { root } = pin.installation;
  const connection = await deps.connect(pin.daemon.socketPath);
  if (!connection.ok) return;
  try {
    const response = await connection.value.request("thread/read", { threadId: observed.threadId, includeTurns: true });
    if (!response.ok || !isRecord(response.value) || !isRecord(response.value.thread)) return;
    const active = requestOf(response.value, input, root);
    const { turns } = response.value.thread;
    if (!Array.isArray(turns) || !isDeepStrictEqual(active, {
      digest: pin.digest, requestHash: pin.requestHash, observed, reply,
    }) || new Set(turns.map(t => t.id)).size !== turns.length) return;
    const from = turns.findIndex(t => t.id === entryTurn && t.status === "completed");
    const to = turns.findIndex(t => t.id === observed.turnId);
    if (from < 0 || to < from + 3) return;
    let match: PriorApproval | undefined;
    for (let i = from + 1; i + 1 < to; i++) {
      const prompt = turns[i], response = turns[i + 1];
      if (prompt.status !== "completed" || response.status !== "completed" || !Array.isArray(prompt.items)) continue;
      const prior = replyTo(prompt.items, response);
      if (!prior || prior.answerHash !== digest(answer)) continue;
      const approved = selectedMessage(prompt, input, root);
      if (!approved?.requestHash || match) return;
      match = { turnId: approved.observed.turnId, replyId: prior.turnId, executionPath: approved.observed.skill.path,
        ...(pinMessages && { messages: { question: prior.questionId, answer: prior.messageId } }),
        requestHash: approved.requestHash, questionHash: prior.questionHash,
        binding: digest([pin.daemon, pin.installation, approved.observed, approved.digest]) };
    }
    return match;
  } finally { connection.value.close(); }
}

async function readReply(pin: CapturePin, deps: Deps) {
  const { reply, observed } = pin;
  if (!reply || pin.numbered || pin.idle || pin.unloaded) return;
  const connection = await deps.connect(pin.daemon.socketPath);
  if (!connection.ok) return;
  try {
    const response = await connection.value.request("thread/read", { threadId: observed.threadId, includeTurns: true });
    if (!response.ok || !isRecord(response.value) || !isRecord(response.value.thread)) return;
    const { turns } = response.value.thread;
    if (!Array.isArray(turns)) return;
    const original = turns.at(-2), current = turns.at(-1);
    if (!isRecord(original) || original.id !== observed.turnId || original.status !== "completed"
      || !Array.isArray(original.items) || !isRecord(current) || current.status !== "inProgress") return;
    const message = plainReply(original.items, current);
    if (message && isDeepStrictEqual(message.evidence, reply)) return message.text;
  } finally { connection.value.close(); }
}
