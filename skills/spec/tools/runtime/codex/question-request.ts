import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import type { QuestionRequest } from "../../commands/managed-questions";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { questionDocPath } from "../../plan/kinds";
import { oneLine } from "../../plan/ops/phase-state";
import { askPlan } from "../../questions/plans";
import { readQuestionDoc } from "../../questions/question-doc";
import { openRecordView } from "../../record/view";
import { boardDecisionPrompt } from "./board-decision";
import { bindBoardInvocation, boardWriterSelection, spentBoardProposal, type BoardBinding } from "./board-invocation";
import type { RestartCatalogs } from "./installed-restart";
import { runPairedQuestion, type QuestionScope } from "./paired-questions";
import type { PlanningReads } from "./planning-decisions-native";
import { listQuestions } from "./question-list";
import { questionId, questionRequestText } from "./question-selector";
import { registeredQuestion } from "./registered-question";

export { questionRequestText };

const stale = { ok: false, reason: "Verify this registered writer, the published question and the current phase before continuing." } as const;
const reconcile = { ok: false, uncertain: true, reason: "Question delivery needs reconciliation. Check the shared board before retrying." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function line(text: string) {
  return terminalWord(text) && text.isWellFormed() && text === oneLine(text) && !text.startsWith("--") && Buffer.byteLength(text) <= 4096;
}

export function parseQuestionRequest(argv: readonly string[]) {
  if (!Array.isArray(argv) || argv.length > 5 || argv.some(arg => typeof arg !== "string")) return;
  const [action, spec, phase, question, recommend] = argv;
  if (!spec || !line(spec) || !SPEC_NAME.test(spec) || !phase || !line(phase)) return;
  if ((action === "answer" || action === "unpark") && questionId(phase)) {
    if (argv.length === 3) return { action, spec, id: phase } as const;
    if (argv.length === 5 && question === "--if-version" && recommend && fullCommit(recommend))
      return { action, spec, id: phase, ifVersion: recommend } as const;
    return;
  }
  if (!isPhaseId(phase) || normalizePhaseHint(phase) !== phase || !argv.every(line)) return;
  if ((action === "answer" || action === "unpark") && argv.length === 3) return { action, spec, phase } as const;
  if ((action === "ask" || action === "park") && question && ![question, recommend].some(s => s?.includes(" --recommend ")))
    return { action, spec, phase, question, ...(recommend && { recommend }) } as const;
}

type Context = NonNullable<ReturnType<typeof registeredQuestion>>;
type Request = NonNullable<ReturnType<typeof parseQuestionRequest>>;

function proposal(context: Context, input: Request, bound: BoardBinding, answering: boolean) {
  const { cwd, holder, pin } = bound;
  const { target, view, port, actor, open, answer } = context;
  if ("question" in input && !answering) {
    const operation: QuestionRequest = { ...target, ...input };
    const proposed = askPlan({ ...input, by: actor.ref.id, at: new Date().toISOString() })(view);
    if (open.length || !("ops" in proposed)) return;
    const op = proposed.ops[0];
    if (op?.op !== "create") return;
    const doc = readQuestionDoc(op.doc).doc;
    if (doc && questionId(doc.id)) return { operation, doc };
    return;
  }
  const [doc] = open;
  if (!doc || !answer) return;
  const raw = port.readBlob(answer.questionVersion);
  const phaseBlob = port.readBlob(answer.phaseVersion);
  if (!raw.ok || !phaseBlob.ok) return;
  const opening = "question" in input ? input.action : undefined;
  const action = input.action === "ask" ? "answer" : input.action === "park" ? "unpark" : input.action;
  const operation = { ...answer, action } as const;
  const selector = "id" in input ? { id: input.id, ...(input.ifVersion && { ifVersion: input.ifVersion }) } : undefined;
  const prompt = boardDecisionPrompt({ selector, opening, projectDir: cwd, actor, by: holder.user, target: operation,
    questionTurn: pin.originalTurn, phaseBlob: phaseBlob.value, questionBlob: raw.value });
  if (prompt.ok && prompt.value.request === questionRequestText(input))
    return { operation, doc, decision: { ...prompt.value, selector, opening } };
}

async function preview(bound: BoardBinding, args: readonly string[], answering: boolean) {
  const input = parseQuestionRequest(args);
  const { cwd, active, common, holder, git, pin } = bound;
  if (!input || !active.matchesRequest(questionRequestText(input)) || !bound.current()) return;
  const writer = await boardWriterSelection(bound);
  if (!writer || bound.input.executionPath !== join(writer.selection.codexRoot, "skills/spec/SKILL.md")) return;
  const context = registeredQuestion({ cwd, common, holder, git, branch: pin.branch,
    own: writer.selection.own, generation: writer.generation }, input);
  if (!context) return;
  const proposed = proposal(context, input, bound, answering);
  if (!proposed) return;
  const { actor, port, tip } = context;
  const { operation, doc, decision } = proposed;
  const scope = { ...writer.selection, executionPath: bound.input.executionPath, common, holder, operation };
  const fingerprint = digest([pin, tip.sha, decision, { ...scope, selectionId: pin.originalTurn }]);
  return { decision, scope, doc, actor, port, tip: tip.sha, saved: JSON.stringify({ args, fingerprint }) };
}

type Draft = NonNullable<Awaited<ReturnType<typeof preview>>>;

function acknowledge(draft: Draft, sha: string, text?: string) {
  const { port, actor, doc, scope } = draft;
  const tip = port.fetchTip();
  if (tip.kind !== "at" || tip.sha !== sha) return;
  const view = openRecordView(port, tip);
  if (!view.ok) return;
  const raw = view.value.doc(questionDocPath(scope.operation.spec, doc.id));
  const saved = readQuestionDoc(raw).doc;
  if (!isRecord(raw) || !saved || saved.id !== doc.id || saved.about !== doc.about || saved.kind !== doc.kind
    || saved.question !== doc.question || saved.recommend !== doc.recommend) return;
  if ("question" in scope.operation) {
    if (saved.answer || saved.askedBy !== actor.ref.id || !isDeepStrictEqual(raw.askedBySession, actor)) return;
  } else {
    if (!saved.answer || saved.answer.by !== scope.holder.user || !isRecord(raw.answer) || !isDeepStrictEqual(raw.answer.actor, actor)
      || text !== saved.answer.text || (saved.kind === "gate" && raw.answer.approvedVersion !== scope.operation.questionVersion)) return;
  }
  return { id: saved.id, about: saved.about, kind: saved.kind, state: saved.answer ? "answered" : "parked" } as const;
}

async function replyText(bound: BoardBinding, history: PlanningReads) {
  const threadId = bound.input.expectedOwn.id;
  const result = await history.request("thread/read", { threadId, includeTurns: true });
  if (!result.ok || !isRecord(result.value) || !isRecord(result.value.thread)) return;
  const { id, cwd, turns } = result.value.thread;
  if (id !== threadId || cwd !== bound.cwd || !Array.isArray(turns)) return;
  const latest = turns.at(-1);
  if (!isRecord(latest) || latest.id !== bound.active.selectionId || !Array.isArray(latest.items)) return;
  const first = latest.items[0];
  if (!isRecord(first) || first.type !== "userMessage" || !Array.isArray(first.content) || first.content.length !== 1 || !isRecord(first.content[0])) return;
  const { text } = first.content[0];
  if (typeof text === "string" && text.isWellFormed() && terminalWord(text) && bound.active.matchesAnswer(text)) return text;
}

async function openQuestion(bound: BoardBinding, draft: Draft, args: string[]) {
  const authorize = async (scope: QuestionScope) => isDeepStrictEqual(scope, draft.scope) && (await bound.active.refresh()).ok
    && bound.consume(draft.saved) ? { ok: true, value: true } as const : stale;
  try {
    const result = await runPairedQuestion(bound.input, draft.scope.operation, { authorize },
      { ...bound.deps, questionTip: draft.tip });
    if (!result.ok) return result.attemptedBy ? reconcile : stale;
    if (result.value.kind !== "landed" || !isDeepStrictEqual(result.attemptedBy, draft.actor)) return reconcile;
    const question = acknowledge(draft, result.value.sha);
    if (!question) return reconcile;
    const pending = await preview(bound, args, true);
    const spent = spentBoardProposal(draft.saved, bound.active.selectionId);
    if (!pending?.decision || pending.tip !== result.value.sha || pending.doc.id !== question.id
      || !isDeepStrictEqual(pending.actor, draft.actor) || !(await bound.active.refresh()).ok || !bound.current()
      || !changeIfUnchanged(bound.file, spent, pending.saved)) return reconcile;
    return { ok: true, value: { ...result.value, question, finalAnswer: pending.decision.question } } as const;
  } catch { return reconcile; }
}

async function answerQuestion(bound: BoardBinding, draft: Draft) {
  const { decision } = draft;
  if (!decision || draft.saved !== bound.saved || !bound.active.matchesQuestion(decision.question)) return stale;
  const history = await bound.history();
  if (!history) return stale;
  try {
    const text = await replyText(bound, history);
    if (!text) return stale;
    const { binding, selector, opening } = decision;
    const receipt = { questionTurn: bound.active.originalTurn, turn: bound.active.selectionId, userText: text, binding, adjacent: true as const,
      ...(selector && { selector }), ...(opening && { opening }) };
    const expected = { ...draft.scope, receipt };
    const authorize = async (scope: QuestionScope) => isDeepStrictEqual(scope, expected) && (await bound.active.refresh()).ok
      && bound.current() ? { ok: true, value: true } as const : stale;
    const result = await runPairedQuestion(bound.input, draft.scope.operation, { authorize, receipt, consumeAnswer: bound.consume },
      { ...bound.deps, history, questionTip: draft.tip });
    if (!result.ok) return { ok: false, reason: result.reason } as const;
    if (result.value.kind !== "landed" || !isDeepStrictEqual(result.attemptedBy, draft.actor)) return reconcile;
    const question = acknowledge(draft, result.value.sha, text);
    return question ? { ok: true, value: { ...result.value, question } } as const : reconcile;
  } finally { history.close(); }
}

export async function runQuestionRequest(argv: readonly string[], readers?: RestartCatalogs) {
  try {
    const confirm = isDeepStrictEqual(argv, ["reply", "question"]);
    const command = [...argv];
    if (command[0] === "question" && command[1] === "list") return await listQuestions(command, readers);
    if (!confirm && !parseQuestionRequest(command)) return stale;
    const bound = await bindBoardInvocation(confirm ? "reply" : "question", readers);
    if (!bound) return stale;
    const row = parseJson(bound.saved ?? "");
    const args = confirm ? isRecord(row) && Array.isArray(row.args) && row.args : command;
    if (!args) return stale;
    const draft = await preview(bound, args, confirm);
    if (!draft || !(await bound.active.refresh()).ok || !bound.current()) return stale;
    if (confirm) return await answerQuestion(bound, draft);
    if (!draft.decision) return await openQuestion(bound, draft, args);
    return createExclusive(bound.file, draft.saved, crypto.randomUUID())
      ? { ok: true, value: { kind: "question", finalAnswer: draft.decision.question } } as const : stale;
  } catch { return stale; }
}

if (import.meta.main) {
  const result = await runQuestionRequest(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
