import { join } from "node:path";
import { fullCommit } from "../../core/commit";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { loadSettings } from "../../playbook/settings";
import { questionLine, questionRows, questionsSummary } from "../../questions/list";
import { questionDocPath } from "../../plan/kinds";
import { isPlainObject } from "../../record/document";
import { readActor } from "../../sessions/session-doc";
import { RECORD_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { readRecordSnapshot, recordLayout, type RecordView } from "../../record/view";
import { bindBoardInvocation, boardWriterSelection } from "./board-invocation";
import type { RestartCatalogs } from "./installed-restart";
import { questionPlanAt } from "./registered-question";

const stale = { ok: false, reason: "Verify the published board and requested scope, then list questions again." } as const;
type Listing = { spec?: string; all: boolean; json: boolean };

export function parseQuestionList(argv: readonly string[]): Listing | undefined {
  if (!Array.isArray(argv) || argv.length > 5 || argv[0] !== "question" || argv[1] !== "list") return;
  const args = argv.slice(2);
  if (args.some(arg => typeof arg !== "string" || !arg.isWellFormed() || !terminalWord(arg))) return;
  const spec = args[0]?.startsWith("--") ? undefined : args.shift();
  if (spec !== undefined && (!SPEC_NAME.test(spec) || Buffer.byteLength(spec) > 255)) return;
  if (args.some(arg => arg !== "--all" && arg !== "--json") || new Set(args).size !== args.length) return;
  return { spec, all: args.includes("--all"), json: args.includes("--json") };
}

export function listedQuestions(view: RecordView, { spec, all, json }: Listing) {
  if (recordLayout(view) !== RECORD_LAYOUT || view.tip.kind !== "at" || !fullCommit(view.tip.sha)) return;
  const paths = view.paths().filter(path => !spec || path.startsWith("specs/" + spec + "/"));
  const names = new Set(paths.flatMap(path => /^specs\/([^/]+)\/(?:spec\.json$|questions\/)/.exec(path)?.[1] ?? []));
  if (spec !== undefined && !names.has(spec)) return;
  for (const name of names) if (!questionPlanAt(view, name)) return;
  const questions = questionRows({ ...view, paths: () => paths }, all).map(row => {
    const raw = view.doc(questionDocPath(row.spec, row.id));
    if (!isPlainObject(raw)) throw Error("Missing question");
    const askedBySession = readActor(raw.askedBySession);
    const actor = isPlainObject(raw.answer) && readActor(raw.answer.actor);
    return { ...row, ...(askedBySession && { askedBySession }), ...(row.answer && actor && { answer: { ...row.answer, actor } }) };
  });
  const scope = spec ? "Joined spec " + spec : "All joined specs in this project";
  const summary = spec
    ? spec + " · " + questions.length + (all ? " total" : " open") + (questions.length === 1 ? " question." : " questions.")
    : questionsSummary(questions, all);
  const heading = scope + " · published board at " + view.tip.sha + ". Local pending changes excluded.";
  const message = [heading, ...questions.map(questionLine), summary].join("\n");
  return { kind: "questions", scope, spec: spec ?? null, tip: view.tip.sha, publishedOnly: true, all, questions,
    ...(!json && { message }) } as const;
}

export async function listQuestions(argv: readonly string[], readers?: RestartCatalogs) {
  const request = parseQuestionList(argv);
  if (!request) return stale;
  const bound = await bindBoardInvocation("question", readers);
  if (!bound || !bound.active.matchesRequest(argv.join(" ")) || !bound.current() || !loadSettings(bound.cwd).board.record) return stale;
  const writer = await boardWriterSelection(bound);
  if (!writer || bound.input.executionPath !== join(writer.selection.codexRoot, "skills/spec/SKILL.md")) return stale;
  const port = gitRecordPort(bound.git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") return stale;
  const read = readRecordSnapshot(port, tip.sha);
  const value = read.ok && listedQuestions(read.value, request);
  if (!value || !bound.current() || !(await bound.active.refresh()).ok) return stale;
  const fresh = port.fetchTip();
  if (fresh.kind !== "at" || fresh.sha !== tip.sha || !bound.current()) return stale;
  return { ok: true, value } as const;
}
