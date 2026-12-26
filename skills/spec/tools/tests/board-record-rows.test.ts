import { describe, expect, test } from "bun:test";
import { boardGraph } from "../ready/board-graph";
import { buildBoard } from "../board/lanes";
import { renderBoard } from "../board/render";
import { unopenedPrs } from "../board/record-rows";
import type { FlightRow } from "../board/model";
import { NOW, boardInputs, specFixture } from "./board-factories";
import { phaseState } from "./factories";
import { viewOf } from "./fake-record";
import { cardDoc, joinedDocs, phaseDoc, prDoc, sourceDoc, task } from "./record-factories";
import { planSourceOf } from "../plan/read-plans";

const row = (overrides: Partial<FlightRow>): FlightRow => ({ spec: "alpha", phase: "2", workspace: "", next: "built, PR not opened", ...overrides });

describe("unopenedPrs", () => {
  test("one row per PR group, naming its built phases", () => {
    const rows = [row({ phase: "2", prGroup: "A" }), row({ phase: "3", prGroup: "A" }), row({ phase: "4" }), row({ phase: "5", next: "executing" })];
    expect(unopenedPrs(rows)).toEqual([
      { kind: "open-pr", spec: "alpha", prGroup: "A", phases: ["2", "3"] },
      { kind: "open-pr", spec: "alpha", phases: ["4"] },
    ]);
  });
});

test("a built joined phase with no PR is in flight and under needs you", () => {
  const alpha = specFixture("alpha", { phases: [phaseState({ id: "2", done: true })] });
  const inputs = boardInputs([alpha], { joinedActivity: new Map([["alpha#2", { tickedIn: [], wipIn: [], built: { prGroup: "A", prNotOpened: true } }]]) });
  const board = buildBoard(inputs, NOW);
  expect(board.lanes.inFlight).toMatchObject([{ spec: "alpha", phase: "2", prGroup: "A", next: "built, PR not opened" }]);
  expect(board.lanes.needsYou).toContainEqual({ kind: "open-pr", spec: "alpha", prGroup: "A", phases: ["2"] });
  expect(renderBoard(board)).toContain("built, PR not opened → open it");
});

test("cards on the record: one whose covering phase is done on main can close; a done card over an open phase is flagged", () => {
  const alpha = specFixture("alpha", { phases: [phaseState({ id: "1", done: true }), phaseState({ id: "2" })] });
  const closed = { at: "2026-11-13", by: "Anton", why: "shipped" };
  const view = viewOf({
    "cards/0/c1.json": cardDoc({ id: "c1", title: "Keep events visible", coveredBy: ["alpha#1"] }),
    "cards/0/c2.json": cardDoc({ id: "c2", title: "Filters say what they hide", status: "done", closed, coveredBy: ["alpha#2"] }),
  });
  const board = buildBoard(boardInputs([alpha], { plans: planSourceOf({ kind: "read", view, live: true }) }), NOW);
  expect(board.lanes.needsYou).toEqual(expect.arrayContaining([
    { kind: "card-close", card: "c1", title: "Keep events visible", covers: ["alpha#1"] },
    { kind: "card-open", card: "c2", title: "Filters say what they hide", open: ["alpha#2 is open"] },
  ]));
  const text = renderBoard(board);
  expect(text).toContain("Card c1 can close: alpha#1 complete");
  expect(text).toContain("Card c2 is done, but alpha#2 is open");
});

test("after closing a request the last generated card asks about the spec until it finishes", () => {
  const design = (approved: boolean) => phaseDoc({
    work: "design", code: false, gate: "design",
    tasks: [task({ text: "Gate: Approve design", gate: true, ...(approved && { done: true, evidence: "Approved" }) })],
  });
  const cards = {
    "cards/0/c1.json": cardDoc({ id: "c1", status: "done", closed: { at: "2026-12-20", by: "A", why: "shipped" }, coveredBy: ["alpha"] }),
    "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: ["alpha"] }),
    "sources/c2/a.json": sourceDoc({ card: "c2", app: "spec", ref: "spec:alpha" }),
  };
  const show = (status: string, phase?: ReturnType<typeof phaseDoc>) => {
    const view = viewOf({ ...cards, ...(phase && joinedDocs("alpha", [phase])) });
    const alpha = specFixture("alpha", { status, phases: [phaseState({ id: "1", done: true })] });
    const plans = planSourceOf({ kind: "read", view, live: true });
    alpha.node.phases = plans.marks("alpha") ?? alpha.node.phases;
    return renderBoard(buildBoard(boardInputs([alpha], { plans }), NOW));
  };
  const merged = phaseDoc({ work: "code", tasks: [task({ done: true, evidence: "abc1234" })],
    merges: [{ number: 1, head: "a".repeat(40), mergedSha: "b".repeat(40), tasks: ["1.1"] }] });
  expect(show("active", merged)).not.toMatch(/Is the spec complete|Card c2 can close/);
  expect(show("active", { ...merged, deployed: "2026-12-27" })).toContain("Is the spec complete?");
  // A joined gate takes precedence over a finished mark in files.
  expect(show("active", design(false))).not.toContain("Is the spec complete?");
  expect(show("active", design(true))).toContain("Is the spec complete?");
  expect(show("active")).toContain("All phases finished. Is the spec complete?");
  expect(show("active")).not.toContain("Card c2 can close");
  expect(show("done")).toContain("Card c2 can close");
});

test("a generated card waits for a required check and new work after release", () => {
  const show = (needs: string[], done: boolean) => {
    const view = viewOf({
      ...joinedDocs("alpha", [
        phaseDoc({ deployed: "2026-12-26", tasks: [task({ done })] }),
        phaseDoc({ id: "2", work: "check", code: false }),
      ]),
      ...joinedDocs("beta", [phaseDoc({ needs })]),
      "cards/0/c1.json": cardDoc({ id: "c1", coveredBy: ["alpha"] }),
      "sources/c1/a.json": sourceDoc({ card: "c1", app: "spec", ref: "spec:alpha" }),
    });
    const plans = planSourceOf({ kind: "read", view, live: true });
    const { nodes } = boardGraph(view);
    return buildBoard(boardInputs([], { plans, nodes }), NOW).lanes.needsYou;
  };
  expect(show(["alpha#2"], true)).toBeEmpty();
  expect(show(["alpha"], false)).toBeEmpty();
  expect(show(["alpha"], true)).toEqual([{ kind: "spec-complete", spec: "alpha", card: "c1", hasFollowUps: true }]);
});

test("a closed final PR keeps spec-branch mode and is a needs-you row", () => {
  const alpha = specFixture("alpha", { phases: [phaseState({ id: "2", done: true })] });
  const node = { ...alpha.node, specBranch: { cutFrom: "abc", shipAlone: [] } };
  const closed = prDoc({ group: "default", branch: "feat/alpha", number: 31, state: "closed" });
  const inputs = boardInputs([{ ...alpha, node }], { prDocs: new Map([["alpha", [closed]]]) });
  const board = buildBoard(inputs, NOW);
  expect(board.lanes.needsYou).toContainEqual({ kind: "final-pr-closed", spec: "alpha", pr: 31 });
  expect(renderBoard(board)).toMatch(/#31 final PR closed .*alpha$/m);
});

test("outside the mode a closed default PR is no row", () => {
  const alpha = specFixture("alpha", { phases: [phaseState({ id: "2", done: true })] });
  const closed = prDoc({ group: "default", branch: "feat/alpha", number: 31, state: "closed" });
  const board = buildBoard(boardInputs([alpha], { prDocs: new Map([["alpha", [closed]]]) }), NOW);
  expect(board.lanes.needsYou.some((row) => row.kind === "final-pr-closed")).toBe(false);
});
