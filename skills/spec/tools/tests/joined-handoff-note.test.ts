import { expect, test } from "bun:test";
import { questionDocPath } from "../plan/kinds";
import { RECORD_LAYOUT } from "../record/layout";
import { joinedHandoffNote } from "../plan/joined-handoff-note";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc } from "./record-factories";

const at = "2026-12-12T09:10:00Z";
const handoff = { note: "Next step.\n", by: "peer", at };
const answer = { text: "Keep it.", by: "author", at };
const docs = joinedDocs("checkout", [phaseDoc({ handoff }), phaseDoc({ id: "2" })], { layout: RECORD_LAYOUT });
const first = questionDocPath("checkout", "q1");
const second = questionDocPath("checkout", "q2");

test("answered phase questions remain history and an independent open phase stays parked", () => {
  const view = viewOf({ ...docs, [first]: questionDoc({ answer }), [second]: questionDoc({ id: "q2", about: "checkout#2" }) });
  expect(joinedHandoffNote(view, "checkout", "1")).toEqual(handoff);
  expect(view.doc(first)).toEqual(questionDoc({ answer }));
});

test("an answer does not clear another open phase question or task gate", () => {
  for (const row of [questionDoc({ id: "q2" }), questionDoc({ id: "q2", kind: "gate", about: "checkout#1:1.1" })]) {
    const view = viewOf({ ...docs, [first]: questionDoc({ answer }), [second]: row });
    expect(joinedHandoffNote(view, "checkout", "1")).toBeUndefined();
  }
});

test("unreadable or misplaced question documents cannot silently disappear from the check", () => {
  for (const row of [{ ...questionDoc(), answer: {} }, questionDoc({ id: "q3", answer }), false]) {
    expect(joinedHandoffNote(viewOf({ ...docs, [first]: row }), "checkout", "1")).toBeUndefined();
  }
});
