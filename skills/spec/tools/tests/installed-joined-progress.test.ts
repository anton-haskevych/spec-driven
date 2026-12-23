import { expect, test } from "bun:test";
import { progressRequest } from "./installed-joined-progress";

test("the SDK fixture accepts one bounded joined update without arguments that could supply identity or consent", () => {
  const request = "update alpha 1";
  const task = "1.2";
  const evidence = "src/codex.ts";
  expect(progressRequest(request, task, evidence)).toEqual({ spec: "alpha", phase: "1", request, task, evidence });
  for (const text of ["resume alpha 1", "update alpha", "update 1", "update alpha phase 1",
    "update alpha 1 --approved", "reply update alpha 1", "update ../alpha 1", request + "\n"]) {
    expect(progressRequest(text, task, evidence)).toBeUndefined();
  }
  for (const field of ["", "--approved", " ", "a\nb", "\u0000", "x".repeat(4097)]) {
    expect(progressRequest(request, task, field)).toBeUndefined();
    expect(progressRequest(request, field, evidence)).toBeUndefined();
  }
});
