import { isDeepStrictEqual } from "node:util";
import { managedBoard, type ManagedBoardResult } from "../../commands/managed-board";
import type { ConfirmedAnswer, QuestionRequest } from "../../commands/managed-questions";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { fullCommit } from "../../core/commit";
import type { Git } from "../../core/git";
import type { Result } from "../../core/result";
import { systemAsyncRunner } from "../../core/run";
import { SPEC_NAME } from "../../launch/title";
import { phaseDocPath, questionDocPath, specDocPath } from "../../plan/kinds";
import { gitRecordPort } from "../../record/ref";
import type { AnswerReceipt, BoardDecisionScope, readConfirmedAnswer } from "./board-decision";
import { approvedFieldTip as approvedTip } from "./field-request-guard";
import type { InstalledSelection } from "./installed-selection";
import type { BoardScope, PairedBoardDeps } from "./paired-board";
import { bindBoardWriter, systemBoardWriter as system } from "./paired-board-writer";
import { connectPickup } from "./pickup-native";
import type { PlanningReads } from "./planning-decisions-native";
import { localDaemon } from "./probe";
import { questionId } from "./question-selector";

type Receipt = AnswerReceipt & Pick<BoardDecisionScope, "opening" | "selector"> & { questionTurn: string };
export type QuestionScope = Omit<BoardScope, "operation" | "recovery"> & { operation: QuestionRequest; receipt?: Receipt };
export interface QuestionAuthority {
  authorize(scope: QuestionScope): Promise<Result<true>>;
  receipt?: Receipt;
  consumeAnswer?(): boolean;
}
export interface PairedQuestionDeps extends PairedBoardDeps {
  history?: PlanningReads;
  questionTip?: string;
}

const CHANGED = { ok: false, reason: "cannot confirm the current project, writer or board question" } as const;
const DENIED = { ok: false, reason: "explicit authority for this question and a separate user reply for answers are required" } as const;

function currentDecision(git: Git, scope: QuestionScope): BoardDecisionScope | undefined {
  const { operation: target, receipt, own, holder, cwd } = scope;
  if (!receipt || (target.action !== "answer" && target.action !== "unpark")) return;
  const { spec, phase, id, specVersion, phaseVersion, questionVersion } = target;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") return;
  const versions = port.blobIdsByPath(tip.sha);
  if (!versions.ok || versions.value.get(specDocPath(spec)) !== specVersion
    || versions.value.get(phaseDocPath(spec, phase)) !== phaseVersion
    || versions.value.get(questionDocPath(spec, id)) !== questionVersion) return;
  const phaseBlob = port.readBlob(phaseVersion);
  const questionBlob = port.readBlob(questionVersion);
  if (!phaseBlob.ok || !questionBlob.ok) return;
  return {
    target, selector: receipt.selector, opening: receipt.opening, actor: { ref: own, host: holder.host }, by: holder.user, projectDir: cwd,
    questionTurn: receipt.questionTurn, phaseBlob: phaseBlob.value, questionBlob: questionBlob.value,
  };
}

async function confirmed(git: Git, scope: QuestionScope, deps: PairedQuestionDeps,
  read: typeof readConfirmedAnswer): Promise<Result<ConfirmedAnswer>> {
  const decision = currentDecision(git, scope);
  if (!decision || !scope.receipt) return DENIED;
  if (deps.history) return read(deps.history, decision, scope.receipt);
  if (deps !== system || deps.env.CODEX_HOME) return DENIED;
  const daemon = () => localDaemon({ run: (argv, options) => systemAsyncRunner.run(argv, { ...options, cwd: scope.cwd }) });
  const endpoint = await daemon();
  if (!endpoint.ok) return CHANGED;
  const connected = await connectPickup(endpoint.value.socketPath);
  if (!connected.ok) return CHANGED;
  try {
    const result = await read(connected.value, decision, scope.receipt);
    return isDeepStrictEqual(endpoint, await daemon()) ? result : CHANGED;
  } finally { connected.value.close(); }
}

export async function runPairedQuestion(input: InstalledSelection, request: QuestionRequest, authority: QuestionAuthority,
  deps: PairedQuestionDeps = system): Promise<ManagedBoardResult> {
  try {
    const operation = structuredClone(request);
    const receipt = structuredClone(authority?.receipt);
    const { action, spec, phase, generation, specVersion, phaseVersion } = operation;
    const answering = action === "answer" || action === "unpark";
    if (typeof authority?.authorize !== "function" || (!answering && action !== "ask" && action !== "park")
      || !generation || !SPEC_NAME.test(spec) || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase
      || !fullCommit(specVersion) || !fullCommit(phaseVersion) || answering !== !!receipt) return DENIED;
    if (answering && (input.expectedOwn.source.runtime !== "codex" || !questionId(operation.id) || !fullCommit(operation.questionVersion))) return DENIED;
    const skills = answering ? ["spec", "spec-execute"] : ["spec", "spec-execute", "spec-handoff"];
    const writer = await bindBoardWriter(input, skills, deps);
    if (!writer.ok) return writer;
    if (receipt && receipt.turn !== writer.scope.selectionId) return DENIED;
    const intended = { ...writer.scope, operation, ...(receipt && { receipt }) };
    const scope = structuredClone(intended);
    const authorized = await authority.authorize(scope);
    if (authorized?.ok !== true || authorized.value !== true || !isDeepStrictEqual(scope, intended)) return DENIED;
    return await managedBoard(writer.scope.cwd, operation, {
      ...writer.bound,
      ...(deps.questionTip !== undefined && { seams: approvedTip(writer.scope.common, deps.questionTip) }),
      async readConfirmedAnswer() {
        const answer = await confirmed(writer.git, intended, deps, writer.read);
        return answer.ok && (await writer.bound.refreshSessions()).ok
          && (!authority.consumeAnswer || authority.consumeAnswer()) ? answer : DENIED;
      },
    });
  } catch { return CHANGED; }
}
