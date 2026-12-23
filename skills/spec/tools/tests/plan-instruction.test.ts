import { expect, test } from "bun:test";
import { instructionText, needsPlanDecision, planInstruction } from "../plan/instruction";

test("a native instruction distinguishes task boundaries, quoting and scope", () => {
  expect(instructionText(["Build", "--add", "Review"])).not.toBe(instructionText(["Build --add Review"]));
  expect(instructionText(['"Build"'])).not.toBe(instructionText(["Build"]));
  const edit = { action: "edit", spec: "alpha", task: "1.1", text: "Keep both", from: "1" } as const;
  expect(planInstruction(edit)).toBe('update alpha edit 1.1 "Keep both" --from 1');
  expect(planInstruction(edit, true)).toBe('alpha edit 1.1 "Keep both" --from 1');
  expect(needsPlanDecision(edit)).toBeFalse();
  expect(needsPlanDecision({ action: "drop", spec: "alpha", task: "1.1" })).toBeTrue();
  expect(planInstruction({ action: "join", spec: "alpha" }, true)).toBeUndefined();
});

