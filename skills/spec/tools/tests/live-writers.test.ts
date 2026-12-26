import { expect, test } from "bun:test";
import { changePlanners } from "../plan/intents";
import { prDocPath, specDocPath } from "../plan/kinds";
import { prSyncPlan } from "../plan/pr-sync";
import { LIVE_LAYOUT } from "../record/layout";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, releaseRequest, task } from "./record-factories";

const phase = phaseDoc({ pr: "A", tasks: [task({ done: true })] });
const board = (layout: number, extra = {}) => viewOf({ ...joinedDocs("x", [phase], { layout, ...extra }),
  [prDocPath("x", "A")]: prDoc({ number: 7, state: "open" }) });

test("the merge protects only the tracked spec and never skips an upgrade or active release handoff", () => {
  const seen = { number: 7, state: "merged" as const, branch: prDoc().branch, mergedSha: "a".repeat(40) };
  const result = (layout: number, extra = {}) => prSyncPlan([{ spec: "x", seen }], () => false)(board(layout, extra));
  expect(result(4)).toMatchObject({ ops: [expect.anything(), { path: specDocPath("x"), patch: { layout: LIVE_LAYOUT } }] });
  for (const r of [result(3), result(4, { status: "done" }), result(4, { release: releaseRequest() })])
    expect("ops" in r && r.ops).toHaveLength(1);
});

test("a current sender refuses ambiguous old completion and deployment against protected work", () => {
  const status = { spec: "x", key: "status", value: "done" };
  const view = board(LIVE_LAYOUT);
  expect(changePlanners.field!(status)?.(view)).toHaveProperty("refused");
  expect(changePlanners.deployed!({ spec: "x", phase: "1", day: "2026-12-01" })?.(view)).toHaveProperty("refused");
  expect(changePlanners["explicit-status"]!(status)?.(view)).toHaveProperty("ops");
  expect(changePlanners.field!(status)?.(board(4))).toHaveProperty("ops");
});

test("a past merge on a reused branch leaves the new work on its original layout", () => {
  const seen = { number: 6, state: "merged" as const, branch: prDoc().branch, mergedSha: "a".repeat(40) };
  expect(prSyncPlan([{ spec: "x", seen }], () => false)(board(4))).toEqual({ unchanged: true });
});
