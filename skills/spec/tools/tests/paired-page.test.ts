import { expect, test } from "bun:test";
import { cardDocPath } from "../cards/paths";
import { observationRequest } from "../commands/observe";
import { pageJson, snapshotArgs } from "../commands/page";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { renderPage } from "../page/render";
import { phaseDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { runPageRequest } from "../runtime/codex/page-request";
import { pageSummary } from "../runtime/codex/page-summary";
import { renderPageSnapshot } from "../runtime/codex/paired-page-render";
import { viewOf } from "./fake-record";
import { pageDocs, pageModel } from "./page-fixture";
import { cardDoc } from "./record-factories";

test("page summary stays private and refuses variants before discovery", async () => {
  expect(observationRequest(["page", "summary"]).ok).toBeFalse();
  let reads = 0;
  const trap = async (): Promise<never> => { reads++; throw Error("unexpected discovery"); };
  for (const args of [["summary", "c90"], ["summary", "--local"], ["--json", "summary"], ["summary", "--serve"], ["summary "]]) {
    expect((await runPageRequest(["page", ...args], { source: LOCAL_CODEX, request: trap })).ok).toBeFalse();
  }
  expect(reads).toBe(0);
});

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

test("standalone snapshots retain the question, source, gates and coverage without live controls", () => {
  const model = pageModel();
  model.board.footer.sessions = "codex/daemon <offline>";
  model.board.footer.prs = "offline";
  model.board.footer.observation = ["Board record cached", "1 pending board change on this machine"];
  model.board.base.mode = "offline";
  const result = renderPageSnapshot(model, "cached", false);
  if (!result.ok) throw Error(result.reason);
  const html = result.value;
  expect(html).toContain("Reset the Teachers pick each morning?");
  expect(html).toContain("No reset");
  expect(html).toContain("I like having the Upcoming Events");
  expect(html).toContain("1 pending board change");
  expect(html).toContain("Cached base");
  expect(html).toContain("Partial session coverage · codex/daemon &lt;offline&gt;");
  expect(html).toContain("PR checks unavailable");
  expect(html).not.toMatch(/<form|<script|<button|<link|EventSource|\/answer|data-copy|Copy for Claude|Live board/);
  const detail = renderPageSnapshot(model, "cached", false, "c90");
  if (!detail.ok) throw Error(detail.reason);
  expect(detail.value).toContain("Filters say what they hide");
  expect(detail.value).not.toContain("Private lessons held until paid");
  expect(renderPageSnapshot(model, "cached", false, "c99").ok).toBeFalse();
  const missing = renderPageSnapshot(model, "cached", true, "c99");
  if (!missing.ok) throw Error(missing.reason);
  expect(JSON.parse(missing.value)).toMatchObject({ card: null, error: "no card c99 on the board",
    snapshot: { record: "cached", coverage: "partial", cached: true } });
});
