import { expect, test } from "bun:test";
import { decisionRequest } from "../runtime/codex/question-selector";
import { questionDoc } from "./record-factories";

test("a native decision binds only the selected syntax for this question blob", () => {
  const version = "a".repeat(40);
  const target = { action: "answer", spec: "alpha", phase: "1", id: "q2", questionVersion: version,
    specVersion: "b".repeat(40), phaseVersion: "c".repeat(40), generation: crypto.randomUUID() } as const;
  const doc = questionDoc({ id: target.id, question: "Which copy?", recommend: "Both" });
  expect(decisionRequest(target, undefined, "ask", doc)).toBe("ask alpha 1 Which copy? --recommend Both");
  expect(decisionRequest(target, undefined, "park", doc)).toBeUndefined();
  expect(decisionRequest(target, { id: "q2" }, "ask", doc)).toBeUndefined();
  expect(decisionRequest(target)).toBe("answer alpha 1");
  expect(decisionRequest(target, { id: "q2" })).toBe("answer alpha q2");
  expect(decisionRequest(target, { id: "q2", ifVersion: version })).toBe("answer alpha q2 --if-version " + version);
  expect(decisionRequest(target, { id: "q2", ifVersion: target.phaseVersion })).toBeUndefined();
  expect(decisionRequest(target, { id: "q1" })).toBeUndefined();
});
