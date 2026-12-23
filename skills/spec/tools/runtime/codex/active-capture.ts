import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { systemAsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../sessions";
import { type CodexInstallationReader } from "./installation";
import { connectPickup } from "./pickup-native";
import { type WriterSelectionSession } from "./writer-selection";
import { digest, type Bootstrap, type CaptureRequest } from "./active-turn";
import { read, inspectTurn, type Deps } from "./active-observation";

interface CapturedInput {
  selectionId: string;
  executionPath: string;
  binding: string;
  matchesRequest(request: string): boolean;
  matchesQuestion(question: string): boolean;
  matchesAnswer(answer: string): boolean;
  refresh(signal?: AbortSignal): Promise<Result<WriterSelectionSession>>;
}

const unavailable = { ok: false, reason: "cannot verify the active Codex skill and package for this turn" } as const;

const native: Deps = { env: process.env, runner: systemAsyncRunner, connect: connectPickup };

export function captureRestartCodex(request: Omit<Bootstrap, "executionPath">, restart: "question" | "reply", catalog?: CodexInstallationReader) {
  const { cwd, expectedOwn, revision } = request;
  return capture({ cwd, expectedOwn: structuredClone(expectedOwn), revision, restart }, undefined, { ...native, catalog });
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
    ref, cwd, active: { kind: "codex-skill", turn: { id: selectionId, status: "inProgress" } },
    receipts: receipts(pin),
  };
}

export async function capture(input: CaptureRequest, signal: AbortSignal | undefined, deps: Deps): Promise<Result<CapturedInput>> {
  const pin = await read(input, deps, signal);
  if (!pin) return unavailable;
  const { observed, reply } = pin;
  const selectionId = reply?.turnId ?? observed.turnId;
  return { ok: true, value: {
    selectionId, executionPath: observed.skill.path,
    binding: digest([pin.daemon, pin.installation, observed, pin.digest]),
    matchesRequest: request => pin.requestHash === digest(request),
    matchesQuestion: question => reply?.questionHash === digest(question),
    matchesAnswer: answer => reply?.answerHash === digest(answer),
    async refresh(cancel) {
      const fresh = await read(input, deps, cancel, pin.daemon.socketPath);
      if (!fresh || !isDeepStrictEqual(fresh, pin)) return unavailable;
      return { ok: true, value: selection(pin) };
    },
  } };
}
