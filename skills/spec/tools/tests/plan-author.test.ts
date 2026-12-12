import { expect, test } from "bun:test";
import { planAuthorLine } from "../context/plan-author";
import { planSourceOf } from "../plan/read-plans";
import { RECORD_LAYOUT } from "../record/layout";
import { viewOf } from "./fake-record";
import { ALPHA_PHASES, joinedDocs } from "./record-factories";
import { stubRunner } from "./stub-runner";

test("plan attribution skips history for initial, cached and pending views", () => {
  const tip = { kind: "at", sha: "a".repeat(40) } as const;
  const runner = stubRunner([]);
  function author(planVersion: number, live: boolean, pending: number) {
    const view = viewOf(joinedDocs("alpha", ALPHA_PHASES, { layout: RECORD_LAYOUT, planVersion }), tip);
    return planAuthorLine("/reader", runner, planSourceOf({ kind: "read", view, live }, pending), "alpha");
  }

  expect(author(1, true, 0)).toBeUndefined();
  expect(author(2, false, 0)).toBeUndefined();
  expect(author(2, true, 1)).toBeUndefined();
  expect(runner.calls).toBeEmpty();

  expect(author(2, true, 0)).toBeUndefined();
  expect(runner.calls).toHaveLength(1);
  expect(runner.calls[0]?.slice(0, 4)).toEqual(["git", "log", "--first-parent", "--max-count=32"]);
  expect(runner.calls[0]?.slice(-2)).toEqual([tip.sha, "--"]);
});
