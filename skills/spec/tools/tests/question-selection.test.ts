import { expect, test } from "bun:test";
import { questionDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { listedQuestions, parseQuestionList } from "../runtime/codex/question-list";
import { parseQuestionRequest, questionRequestText } from "../runtime/codex/question-request";
import { questionId, selectQuestion } from "../runtime/codex/registered-question";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { claimant } from "./runtime-claim-factories";

const tip = { kind: "at", sha: "a".repeat(40) } as const;
const spec = "alpha";
const layout = RECORD_LAYOUT;
const list = { spec, all: false, json: false };
const generation = crypto.randomUUID();
const first = questionDocPath(spec, "q1");
const second = questionDocPath(spec, "q2");
const asked = questionDoc({ about: "alpha#1:1.1", askedBy: claimant.id });
const closed = { ...asked, answer: { text: "Yes", at: asked.askedAt, by: "Alex" } };
const open = { ...asked, id: "q2", askedBySession: { ref: claimant, host: "here" } };
const docs = {
  [META_PATH]: { layout }, ...joinedDocs(spec, [phaseDoc()], { layout }), [first]: closed, [second]: open,
  ...joinedDocs("beta", [phaseDoc()], { layout }),
  [questionDocPath("beta", "q2")]: { ...open, about: "beta#1", question: "Elsewhere?" },
};

test("listed versions select the exact task, retaining closed history and isolating other specs", () => {
  const view = viewOf(docs, tip);
  const row = listedQuestions(view, list);
  expect(row?.message).not.toContain("Elsewhere");
  expect(row?.questions.map(q => q.id)).toEqual(["q2"]);
  expect(row?.publishedOnly).toBeTrue();
  expect(listedQuestions(view, { ...list, all: true })?.questions[0]).toMatchObject(closed);
  expect(listedQuestions(view, { all: false, json: true })?.questions.map(q => q.spec)).toEqual(["alpha", "beta"]);
  expect(listedQuestions(view, { ...list, spec: "missing" })).toBeUndefined();
  const version = row!.questions[0]!.version;
  expect(version).toBe(view.version(second)!);
  const input = { spec, id: "q2", ifVersion: version };
  expect(selectQuestion(view, input, generation)?.answer).toMatchObject({ id: "q2", questionVersion: version, phase: "1" });
  expect(selectQuestion(view, { spec, id: "q1" }, generation)).toBeUndefined();
  const changed = viewOf({ ...docs, [second]: { ...open, recommend: "No" } }, tip);
  expect(selectQuestion(changed, input, generation)).toBeUndefined();
  expect(selectQuestion(changed, { spec, phase: "1" }, generation)?.answer?.id).toBe("q2");
});

test("unreadable history or contradictory attribution cannot vanish behind the open filter", () => {
  for (const bad of [
    {}, { ...closed, id: "q3" }, { ...closed, about: "beta#1" }, { ...closed, askedBySession: null },
    { ...closed, askedBySession: { ref: { ...claimant, id: "other" }, host: "here" } },
    { ...closed, answer: { ...closed.answer, actor: { ref: claimant } } },
  ]) {
    const view = viewOf({ ...docs, [first]: bad }, tip);
    expect(listedQuestions(view, list)).toBeUndefined();
    expect(selectQuestion(view, { spec, id: "q2" }, generation)).toBeUndefined();
    expect(listedQuestions(view, { ...list, spec: "beta" })?.questions).toHaveLength(1);
  }
});

test("an ID cannot override another open question, missing task, gate or card ownership", () => {
  for (const delta of [
    { [first]: asked }, { [second]: { ...open, about: "alpha#1:missing" } },
    { [second]: { ...open, kind: "gate" } }, { [second]: { ...open, about: "card:c1" } },
    joinedDocs(spec, [phaseDoc({ tasks: [task({ gate: true })] })], { layout }),
  ]) expect(selectQuestion(viewOf({ ...docs, ...delta }, tip), { spec, id: "q2" }, generation)).toBeUndefined();
  const gate = viewOf({ ...docs, [second]: { ...open, kind: "gate" } }, tip);
  expect(selectQuestion(gate, { spec, phase: "1" }, generation)?.open[0]?.kind).toBe("gate");
});

test("the active request must include the exact optional version and canonical ID", () => {
  expect(questionId("q9007199254740992")).toBeFalse();
  for (const action of ["answer", "unpark"]) {
    for (const suffix of [[], ["--if-version", "f".repeat(64)]]) {
      const args = [action, spec, "q1", ...suffix];
      expect(questionRequestText(parseQuestionRequest(args)!)).toBe(args.join(" "));
    }
  }
  expect(parseQuestionList(["question", "list", spec, "--json", "--all"])).toEqual({ spec, all: true, json: true });
  for (const args of [["--json", spec], ["--all", "--all"], ["../alpha"], ["--actor", "other"], ["--yes"]])
    expect(parseQuestionList(["question", "list", ...args])).toBeUndefined();
});

test("published question rows keep qualified actors and leave legacy attribution absent", () => {
  const actor = { ref: claimant, host: "second" };
  const answer = { ...closed.answer, actor };
  const rows = listedQuestions(viewOf({ ...docs, [first]: { ...closed, answer } }, tip), { ...list, all: true })!.questions;
  expect(rows[0]).toMatchObject({ answer });
  expect(rows[0]).not.toHaveProperty("askedBySession");
  expect(rows[1]).toMatchObject({ askedBySession: open.askedBySession });
});

test("opening identity includes the full text and a distinct recommendation", () => {
  for (const action of ["ask", "park"]) {
    const args = [action, spec, "1", "Which copy?"];
    expect(questionRequestText(parseQuestionRequest(args)!)).toBe(args.join(" "));
    expect(questionRequestText(parseQuestionRequest([...args, "Keep both"])!)).toBe(args.join(" ") + " --recommend Keep both");
    expect(parseQuestionRequest([action, spec, "1", "Which copy? --recommend Keep both"])).toBeUndefined();
  }
});
