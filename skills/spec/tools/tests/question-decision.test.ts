import { expect, test } from "bun:test";
import { decisionText, recordedGateApproval } from "../questions/decision";

test("ordinary decisions preserve the answer and exclude other commands, deferrals and approvals", () => {
  for (const answer of ["Blue", "Keep both.", "No, keep the original."]) expect(decisionText("reply", answer)).toBe(answer);
  for (const text of ["", " ", "Wait.", "Maybe later", "Please hold off", "Can we revisit?", "status alpha",
    "Yes, park this question", "Can you check status", "Thanks.", "Not sure", "answer beta q1", "Keep  both", "Keep\nboth", "I approve this gate.", "Answer " + "a".repeat(16) + " Blue"])
    expect(decisionText("reply", text)).toBeUndefined();
});

test("a gate requires an explicit decision and recorded evidence for that revision", () => {
  const version = "e".repeat(40);
  for (const text of ["yes", "Approve", "Blue", "I approve this gate if it passes", "Approve this gate?", "Approve gate " + "1".repeat(16)])
    expect(decisionText("approval", text)).toBeUndefined();
  const words = "I approve this gate.";
  expect(decisionText("approval", words)).toBe(words);
  expect(recordedGateApproval(words, version, undefined)).toBeFalse();
  expect(recordedGateApproval(words, version, "other")).toBeFalse();
  expect(recordedGateApproval(words, version, version)).toBeTrue();
  expect(recordedGateApproval("Approve gate " + "1".repeat(16), version, undefined)).toBeTrue();
});
