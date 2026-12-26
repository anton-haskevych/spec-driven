import { expect, test } from "bun:test";
import { releaseDecision, type WorkflowRun } from "../plan/live-rules";

const failed: WorkflowRun = { id: 1, workflow: 7, name: "Publish", started: 100, result: "failure" };
const later = { ...failed, id: 2, started: 200, result: "success" } as const;

test("only a later success of the failed workflow proven on a containing default branch recovers it", () => {
  for (const run of [{ ...later, workflow: 8 }, { ...later, started: 100 }, later]) {
    expect(releaseDecision([failed], undefined, 300, [run])).toEqual({ kind: "failed", workflows: ["Publish"] });
  }
  expect(releaseDecision([failed], undefined, 300, [{ ...later, containsMergeOnDefault: true }])).toEqual({ kind: "live" });
});

test("every run matters, including a pending sibling and a cancelled release", () => {
  expect(releaseDecision([later], undefined, 300).kind).toBe("live");
  expect(releaseDecision([later, { ...failed, result: "pending" }], undefined, 300).kind).toBe("pending");
  expect(releaseDecision([{ ...failed, result: "cancelled" }], undefined, 300).kind).toBe("failed");
  expect(releaseDecision([{ ...failed, result: "other" }], undefined, 300, [{ ...later, containsMergeOnDefault: true }]).kind).toBe("failed");
});

test("only confirmed absence ten minutes after the exact merge counts", () => {
  expect(releaseDecision(undefined, 1, 700000).kind).toBe("pending");
  expect(releaseDecision([], undefined, 700000).kind).toBe("pending");
  expect(releaseDecision([], 1, 600000).kind).toBe("pending");
  expect(releaseDecision([], 1, 600001).kind).toBe("live");
});
