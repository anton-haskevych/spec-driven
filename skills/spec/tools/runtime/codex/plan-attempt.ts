import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import type { Git } from "../../core/git";
import { parseJson } from "../../core/json";
import type { FileChange, Tip } from "../../core/land-on-ref";
import type { RecordPort } from "../../record/ref";
import { openRecordView, viewWith } from "../../record/view";
import { terminalWord } from "../../launch/request";
import { planningIntent } from "../../plan/planning-intent";
import { checkPriorInstruction, checkPriorReceipts } from "./planning-decisions-native";
import { boardProposalFile, spentBoardProposal, type BoardBinding } from "./board-invocation";
import { readEntry } from "./managed-entry-intent";

type Published = { receipt: string; base: Tip; sha: string; ended?: string };
export type PlanAttempt = Published & { originalTurn: string; binding: string; replyTurn: string; answer?: string };

function commit(value: unknown): value is string {
  return typeof value === "string" && fullCommit(value);
}

function tip(value: unknown): value is Tip {
  return isRecord(value) && (value.kind === "at" && commit(value.sha) && Object.keys(value).length === 2
    || value.kind === "absent" && Object.keys(value).length === 1);
}

function encoded(attempt: PlanAttempt) {
  const bytes = JSON.stringify(attempt);
  return JSON.stringify({ attempt, digest: Bun.CryptoHasher.hash("sha256", bytes, "hex") });
}

function proposal(bound: BoardBinding, turn: string) {
  return boardProposalFile(bound.common, bound.input.expectedOwn, turn);
}

export function readAttempt(bound: BoardBinding, turn = bound.pin.originalTurn): PlanAttempt | undefined {
  const file = proposal(bound, turn);
  const text = readEntry(file + ".creation");
  const saved = parseJson(text ?? "");
  if (!isRecord(saved) || !isRecord(saved.attempt)) return;
  const { receipt, base, sha, ended, originalTurn, replyTurn, binding, answer } = saved.attempt;
  if (answer !== undefined && (typeof answer !== "string" || originalTurn === replyTurn)) return;
  if (originalTurn !== turn || typeof replyTurn !== "string" || !terminalWord(replyTurn)
    || typeof binding !== "string" || !terminalWord(binding)) return;
  if (typeof receipt !== "string" || readEntry(file) !== spentBoardProposal(receipt, replyTurn) || !tip(base)
    || !commit(sha) || (ended !== undefined && !commit(ended))) return;
  const attempt = { receipt, base, sha, originalTurn, binding, replyTurn, ...(answer && { answer }), ...(ended && { ended }) };
  if (encoded(attempt) === text) return attempt;
}

export function recordAttempt(port: RecordPort, bound: BoardBinding, receipt: string, prior?: PlanAttempt, answer?: string): RecordPort {
  const { originalTurn, binding } = bound.pin;
  const file = proposal(bound, prior?.originalTurn ?? originalTurn) + ".creation";
  return {
    ...port,
    push(sha, base) {
      const next = prior ? { ...prior, ended: sha } : { receipt, base, sha, originalTurn, binding, replyTurn: bound.active.selectionId, ...(answer && { answer }) };
      if (!bound.current() || !commit(sha) || !child(bound.git, sha, base, bound.holder.user)
        || prior?.ended || (prior && !isDeepStrictEqual(readAttempt(bound, prior.originalTurn), prior))
        || !changeIfUnchanged(file, prior && encoded(prior), encoded(next)) || !bound.current()
        || !isDeepStrictEqual(readAttempt(bound, next.originalTurn), next))
        return { kind: "failed", reason: "Preserve the original plan attempt and verify the published record." };
      return port.push(sha, base);
    },
  };
}

function child(git: Git, sha: string, base: Tip, who: string) {
  const info = git.out(["--no-replace-objects", "show", "--no-show-signature", "--no-notes", "-s", "--format=%P%x00%an%x00%cn", sha, "--"]);
  const parent = base.kind === "at" ? base.sha : "";
  return info.ok && info.value === [parent, who, who].join("\0");
}

export function verifyAttempt(git: Git, port: RecordPort, attempt: Published,
  expected: { changes: FileChange[]; actor: string; who: string }) {
  const { sha, base, ended } = attempt;
  const original = openRecordView(port, base);
  if (!original.ok || !child(git, sha, base, expected.who)) return false;
  const matches = (head: string, changes: FileChange[]) => {
    const approved = viewWith(original.value, changes);
    const actual = openRecordView(port, { kind: "at", sha: head });
    return actual.ok && isDeepStrictEqual(approved.paths(), actual.value.paths())
      && approved.paths().every(path => approved.version(path) === actual.value.version(path));
  };
  if (!matches(sha, expected.changes)) return false;
  return !ended || (child(git, ended, { kind: "at", sha }, expected.who)
    && matches(ended, [...expected.changes, { path: expected.actor, text: undefined }]));
}

export async function approvedCreation(bound: BoardBinding, attempt: PlanAttempt,
  expected: { spec: string; instruction: string; question: string; reply: string }) {
  const { active, input } = bound;
  const { spec, question } = expected;
  const reply = attempt.answer ?? expected.reply;
  if (attempt.answer && !planningIntent("create", reply, spec)) return false;
  const { originalTurn, binding, replyTurn } = attempt;
  const direct = originalTurn === replyTurn;
  if (direct && originalTurn === active.originalTurn)
    return active.selectionId === originalTurn && active.binding === binding && active.matchesRequest(expected.instruction);
  if (originalTurn === active.originalTurn) return active.selectionId === replyTurn && active.binding === binding
    && active.matchesQuestion(question) && active.matchesAnswer(reply);
  const rpc = await bound.history();
  if (!rpc) return false;
  try {
    if (direct) await checkPriorInstruction(rpc, { cwd: bound.cwd, author: input.expectedOwn }, originalTurn,
      { text: expected.instruction, skillPath: active.executionPath, currentTurn: active.selectionId });
    else await checkPriorReceipts(rpc, { cwd: bound.cwd, author: input.expectedOwn },
      [{ questionTurn: originalTurn, turn: replyTurn, question, reply }],
      { text: "create " + spec, skillPath: active.executionPath, currentTurn: active.selectionId });
    return bound.current() && (await active.refresh()).ok;
  } finally { rpc.close(); }
}
