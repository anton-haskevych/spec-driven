import { expect, test } from "bun:test";
import { nextLook, releaseDecision, type WorkflowRun } from "../plan/live-rules";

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

const MINUTE = 60_000, HOUR = 60 * MINUTE;
test.each([
  ["right after the merge", 0, MINUTE / 2],
  ["at the end of the first hour", HOUR - 1, MINUTE / 2],
  ["after an hour", HOUR, 5 * MINUTE],
  ["at the end of the first day", 24 * HOUR - 1, 5 * MINUTE],
  ["after a day", 24 * HOUR, HOUR],
  ["after a week", 7 * 24 * HOUR, HOUR],
])("%s a release is looked at again after its pause", (_, age, pause) => {
  expect(nextLook(1000 + age, 1000)).toBe(1000 + age + pause);
});

test("a merge whose time nobody knows is an old one", () => {
  expect(nextLook(1000, undefined)).toBe(1000 + HOUR);
});
