import { describe, expect, test } from "bun:test";
import { phaseStage } from "../plan/phase-stage";
import { phaseShipped } from "../plan/delivery-history";
import { specPrs } from "../plan/spec-prs";
import { phaseDoc, prDoc, task } from "./record-factories";

const pushed = (id: string) => task({ id, done: true, evidence: "0651e4e on origin/feat/checkout-pr-a" });
const bare = (id: string) => task({ id, done: true, evidence: "0651e4e" });
const open = (id: string) => task({ id });

describe("phaseStage", () => {
  test.each([
    ["no task done, nobody holding it", [open("1.1"), open("1.2")], undefined, false, "todo"],
    ["a session holds it", [open("1.1")], undefined, true, "doing"],
    ["a task done with a pushed commit", [pushed("1.1"), open("1.2")], undefined, false, "doing"],
    ["a ticked box with no branch (S44)", [bare("1.1"), open("1.2")], undefined, false, "todo"],
    ["every task done, PR not opened", [pushed("1.1")], prDoc(), false, "built"],
    ["every task done, PR open", [pushed("1.1")], prDoc({ number: 3, state: "open" }), false, "built"],
    ["every task done, no PR document", [pushed("1.1")], undefined, false, "built"],
    ["its PR merged", [pushed("1.1")], prDoc({ number: 3, state: "merged" }), false, "merged"],
  ] as const)("%s → %s", (_name, tasks, pr, held, expected) => {
    expect(phaseStage(phaseDoc({ pr: "A", tasks: [...tasks] }), pr && specPrs([pr]), held)).toBe(expected);
  });

  test("a previous deployment cannot complete newly open tasks", () => {
    expect(phaseStage(phaseDoc({ tasks: [open("1.1")], deployed: "2026-11-12" }), undefined, true)).toBe("doing");
  });

  test("merged comes from the PR's own state, never from its tasks alone", () => {
    expect(phaseStage(phaseDoc({ tasks: [pushed("1.1"), open("1.2")] }), specPrs([prDoc({ number: 3, state: "merged" })]), false)).toBe("doing");
  });

  test("a task phase is done once every task has its evidence, with no PR", () => {
    const taskPhase = (tasks: ReturnType<typeof task>[]) => phaseDoc({ code: false, tasks });
    expect(phaseStage(taskPhase([task({ id: "1.1", done: true, evidence: "https://example.com/post" })]), undefined, false)).toBe("done");
    expect(phaseStage(taskPhase([task({ id: "1.1", done: true }), open("1.2")]), undefined, false)).toBe("doing");
    expect(phaseStage(taskPhase([open("1.1")]), undefined, false)).toBe("todo");
  });

  // Three of four merged PRs have no note of what they carried.
  test.each([
    ["before its PR merged", "2026-12-20T10:59:59Z", "built here", "merged", "merged"],
    ["when it merged", "2026-12-20T11:00:00Z", "built here", "built", "merged"],
    ["later that day", "2026-12-20T12:00:00Z", "built here", "built", "merged"],
    ["in the evening west of here", "2026-12-21T04:00:00Z", "built here", "built", "merged"],
    ["two days later", "2026-12-22T12:00:00Z", "built here", "built", "built"],
    ["two days later, by a commit of main", "2026-12-22T12:00:00Z", "on main", "merged", "merged"],
  ] as const)("finished %s: a computer that saw the PR, and one that didn't", (_when, doneAt, where, withEnd, withoutEnd) => {
    const evidence = `0651e4e on origin/${where === "on main" ? "main" : "feat/checkout-pr-a · with a note"}`;
    const phase = phaseDoc({ pr: "A", tasks: [task({ id: "1.1", done: true, doneAt, evidence })] });
    const docs = [prDoc({ number: 3, state: "merged", mergedAt: "2026-12-20" })];
    expect([phaseStage(phase, specPrs(docs, new Map([[3, "2026-12-20T11:00:00Z"]]))), phaseStage(phase, specPrs(docs))]).toEqual([withEnd, withoutEnd]);
  });

  test("whoever asks Git also finds work that was ticked in time and never reached the PR", () => {
    const phase = phaseDoc({ pr: "A", tasks: [task({ id: "1.1", done: true, doneAt: "2026-12-20T09:00:00Z", evidence: "0651e4e on origin/feat/checkout-pr-a" })] });
    const prs = specPrs([prDoc({ number: 3, state: "merged", headRefOid: "h1" })], new Map([[3, "2026-12-20T11:00:00Z"]]));
    expect([phaseStage(phase, prs), phaseShipped(phase, prs, { inHead: () => "no" })]).toEqual(["merged", false]);
  });
});
