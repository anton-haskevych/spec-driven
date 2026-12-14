import { expect, test } from "bun:test";
import { registeredHandoffNote } from "../plan/joined-handoff-note";
import { questionDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc } from "./record-factories";

const at = "2026-12-12T12:30:00Z";
const handoff = { by: "writer", at, note: "Keep going.\n" };
const answer = { text: "Approved.", by: "owner", at };
const path = questionDocPath("checkout", "q1");
const docs = {
  ...joinedDocs("checkout", [phaseDoc({ handoff })], { layout: RECORD_LAYOUT, planVersion: 2 }),
  [META_PATH]: { layout: RECORD_LAYOUT },
  [path]: questionDoc({ answer }),
};

test("a registered note requires the exact plan stamp even with an answered question", () => {
  const view = viewOf(docs);
  expect(registeredHandoffNote(view, "checkout", "1", 2)).toEqual(handoff);
  expect(registeredHandoffNote(view, "checkout", "1", 1)).toBeUndefined();
  expect(registeredHandoffNote(view, "checkout", "1", undefined)).toBeUndefined();
  expect(view.doc(path)).toEqual(questionDoc({ answer }));
});

test("a registered note refuses incompatible records, parks, unresolved gates and unreadable questions", () => {
  for (const override of [
    { [META_PATH]: { layout: RECORD_LAYOUT + 1 } },
    { [META_PATH]: {} },
    joinedDocs("checkout", [phaseDoc({ handoff, parks: [{ parkedAt: at, question: "Ready?" }] })],
      { layout: RECORD_LAYOUT, planVersion: 2 }),
    joinedDocs("checkout", [phaseDoc({ handoff })], { layout: RECORD_LAYOUT + 1, planVersion: 2 }),
    { [path]: questionDoc() },
    { [path]: questionDoc({ kind: "gate", about: "checkout#1:1.1" }) },
    { [path]: { ...questionDoc(), answer: {} } },
    { [path]: questionDoc({ id: "q2", answer }) },
  ]) {
    expect(registeredHandoffNote(viewOf({ ...docs, ...override }), "checkout", "1", 2)).toBeUndefined();
  }
});
