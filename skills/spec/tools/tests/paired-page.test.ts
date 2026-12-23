import { expect, test } from "bun:test";
import { cardDocPath } from "../cards/paths";
import { observationRequest } from "../commands/observe";
import { pageJson, snapshotArgs } from "../commands/page";
import { renderPage } from "../page/render";
import { phaseDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { pageSummary } from "../runtime/codex/page-summary";
import { viewOf } from "./fake-record";
import { pageDocs, pageModel } from "./page-fixture";
import { cardDoc } from "./record-factories";

test("local summary separates unknown queue state from recorded plans, questions and unfinished cards", () => {
  const docs = { ...pageDocs(), [META_PATH]: { layout: RECORD_LAYOUT } };
  const summary = pageSummary(viewOf(docs), null);
  expect(summary).toMatchObject({ live: false, pending: null, lines: expect.arrayContaining([
    expect.stringContaining("queue unavailable or busy. Retry record status"), expect.stringContaining("origin was not checked"),
    expect.stringContaining("Local queue changes were not applied to this view"),
    expect.stringContaining("schedule-fixes · 1/3"), expect.stringContaining("q12"), expect.stringContaining("c90 · open"),
  ]) });
  expect(JSON.stringify(summary)).not.toMatch(/c92|c94|Chasity|Upcoming Events|No reset/);
  expect(pageSummary(viewOf(docs, { kind: "absent" }), 0)).toBeUndefined();
  expect(pageSummary(viewOf({ ...docs, [META_PATH]: { layout: RECORD_LAYOUT + 1 } }), 0)).toBeUndefined();
  expect(pageSummary(viewOf({ ...docs, [phaseDocPath("schedule-fixes", "1")]: null }), 0)).toBeUndefined();
});

test("the summary shows the first five unfinished cards by priority and due date with an explicit remainder", () => {
  const docs: Record<string, unknown> = { [META_PATH]: { layout: RECORD_LAYOUT } };
  for (const id of ["c1", "c2", "c3", "c4", "c5"]) docs[cardDocPath(id)] = cardDoc({ id });
  docs[cardDocPath("c6")] = cardDoc({ id: "c6", priority: "p0" });
  docs[cardDocPath("c7")] = cardDoc({ id: "c7", status: "doing", priority: "p0", due: "2026-12-15" });
  const lines = pageSummary(viewOf(docs), 0)?.lines;
  expect(lines).toContain("Nothing queued locally.");
  expect(lines).toContain("Unfinished cards (7)");
  expect(lines?.filter(line => line.startsWith("c")).map(line => line.split(" · ")[0])).toEqual(["c7", "c6", "c1", "c2", "c3"]);
  expect(lines).toContain("… 2 more");
});

test("the private page leaves project dispatch closed and Claude's JSON shape unchanged", () => {
  expect(observationRequest(["page", "--json"]).ok).toBeFalse();
  const model = pageModel();
  expect(pageJson(model)).toBe(JSON.stringify({ page: model }, null, 2));
  expect(pageJson(model, "c90")).toBe(JSON.stringify({ card: model.cards.find(row => row.id === "c90") }, null, 2));
  expect(JSON.parse(pageJson(model, "c89"))).toEqual({ card: null, error: "no card c89 on the board" });
  expect(renderPage(model)).toContain('<form class="acts answer"');
});

test.each([["--serve"], ["--port", "8080"], ["--launch", "token"], ["--json", "--json"],
  ["--local", "--local"], ["c0"], ["c2", "c3"], ["answer"]].map(args => ({ args })))("snapshot arguments reject %j", ({ args }) => {
  expect(snapshotArgs(args)).toBeUndefined();
});

