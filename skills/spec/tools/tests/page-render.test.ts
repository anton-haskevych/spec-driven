import { describe, expect, test } from "bun:test";
import { runtimeInputs } from "./board-runtime-factories";
import { pageJson } from "../commands/page";
import { cardSheet } from "../page/render-card";
import { planView } from "../page/render-plan";
import { phaseDocPath } from "../plan/kinds";
import { cardDocPath } from "../cards/paths";
import { buildPageModel } from "../page/model";
import { renderApp, renderPage } from "../page/render";
import { STYLES } from "../page/styles";
import { boardInputs } from "./board-factories";
import { PAGE_NOW, pageDocs, pageInputs, pageModel } from "./page-fixture";
import { cardDoc, phaseDoc, task } from "./record-factories";

describe("the rendered page", () => {
  const model = pageModel();
  const html = renderPage(model);

  test("is one document with the needs-you count in its title", () => {
    expect(html).toStartWith("<!doctype html>");
    expect(html).toContain(`<title>(${model.needs.mine}) Live board · crm</title>`);
    expect(html).toContain(`<a class="nav" href="#now" data-nav="now">Now<i>${model.needs.mine}</i></a>`);
  });

  test("Now: the question row answers with the version the page showed", () => {
    const version = model.needs.rows[0]?.question?.version ?? "";
    expect(html).toContain(`<form class="acts answer" data-spec="schedule-fixes" data-question="q12" data-version="${version}"><button class="btn pick" type="submit" value="No reset" title="recommended">No reset</button>`);
  });

  test("a question row opens the card it is about", () => {
    expect(html).toContain(`<a class="t" href="#c90" title="Open c90">Reset the Teachers pick each morning?<span>schedule-fixes · phase 3</span></a>`);
  });

  test("rows carry data-id, data-kind and data-stage", () => {
    expect(html).toContain(`<a class="row" href="#c90" data-id="c90" data-kind="card" data-stage="moving" data-tags="Schedule fixes">`);
    expect(html).toContain(`data-id="tag:Schedule fixes" data-kind="project" data-rank="1"`);
  });

  test("sessions: writing now, and a silent one with what it hasn't pushed", () => {
    expect(html).toContain(`<b>schedule fixes 2 · Codex</b><span class="now">now</span>`);
    expect(html).toMatch(/<span class="sess silent"[^>]*><span class="who h1 sm"[^>]*>T<\/span><b>import · Claude Code<\/b>last reported 47m · 3 commits not pushed<\/span>/);
  });

  test("Plan: P0 first with its reason, an overdue row starts open, Done folded with a count", () => {
    expect(html).toContain(`<div class="gh" data-rank="0">P0 <span class="more">1 project</span></div>`);
    expect(html).toMatch(/<details class="proj p0" [^>]*data-due="2026-11-12"[^>]* open><summary><span class="pri p0">P0<\/span><span class="pn"><b>Schedule fixes<\/b><span class="waits">1 waits on an answer<\/span>/);
    expect(html).toContain(`<span class="due late">overdue Nov 12</span>`);
    expect(html).not.toContain("Card fee");
    expect(html).toContain(`<summary class="ph"><b><i class="sq done"></i>Done</b><span class="n">1<i class="chev"></i></span></summary>`);
  });

  test("an opened card: the quote, the phases with their names, the copy line", () => {
    expect(html).toContain(`<section class="sheet" id="c90" data-view="card" data-id="c90" data-kind="card" data-stage="moving" hidden>`);
    expect(html).toContain(`<blockquote>“I like having the Upcoming Events … now it doesn&#x27;t show.”<footer><span>Chasity · imessage · Nov 11</span><span>1 more source</span></footer></blockquote>`);
    expect(html).toContain(`<div class="phase"><i class="sq doing"></i><span>2 · Filter labels · code</span><span class="st doing">doing</span></div>`);
    expect(html).toContain(`<span class="waits">waits on q12</span>`);
    expect(html).toContain(`data-copy="Card c90 &quot;Filters say what they hide&quot;`);
  });

  test("a done card's page says so at the top, with when, who and why, and shows its note under the quote", () => {
    const sheet = html.split('<section class="sheet" id="c92"')[1]?.split("</section>")[0] ?? "";
    expect(sheet).toContain(`<p class="end done"><b>Done</b> Nov 13 by Anton: merged</p>`);
    expect(sheet).toContain(`<p class="note">Spec: schedule-fixes | Items: featured row</p>`);
    expect(sheet).not.toContain("no deadline");
    const long = "Spec: one-attendance-engine. ".repeat(12);
    const folded = renderApp({ ...model, cards: model.cards.map((each) => (each.id === "c92" ? { ...each, note: long } : each)) }).html;
    expect(folded).toContain(`<details class="note" data-id="note:c92"><summary>${long}</summary></details>`);
    expect(html.split('<section class="sheet" id="c94"')[1]?.split("</section>")[0]).toContain(`<p class="end dropped"><b>Dropped</b> Nov 10 by Anton: no</p>`);
  });

  test("a card covering a whole spec shows the spec's progress, not a square per phase", () => {
    const docs = { ...pageDocs(), [cardDocPath("c96")]: cardDoc({ id: "c96", title: "All of it", status: "doing", tags: ["Schedule fixes"], coveredBy: ["schedule-fixes"] }) };
    const page = renderPage(pageModel(pageInputs(docs)));
    const row = page.split(`<a class="row" href="#c96"`)[1]?.split("</a>")[0] ?? "";
    const bar = `<span class="spec-bar" title="schedule-fixes: 1 live, 1 moving, 1 code"><span class="pbar"><i class="live" style="flex:1"></i><i class="moving" style="flex:1"></i><i class="code" style="flex:1"></i></span><span class="n">1/3</span></span>`;
    expect(row).toContain(bar);
    expect(row).not.toContain(`<i class="sq`);
    const panel = page.split(`<a class="pc" href="#c96"`)[1]?.split("</a>")[0] ?? "";
    expect(panel).toContain(bar);
    const sheet = page.split(`<section class="sheet" id="c96"`)[1]?.split("</section>")[0] ?? "";
    expect(sheet).toContain(`<div class="h">Covered by all of <code>schedule-fixes</code></div>`);
    expect(sheet).toContain(`<details class="folded" data-id="c96:schedule-fixes"><summary class="fold">${bar}3 phases<i class="chev"></i></summary>`);
  });

  test("snapshot, JSON and live views keep mixed coverage, merge waits and questions", () => {
    const spec = "schedule-fixes";
    const docs = { ...pageDocs(),
      [phaseDocPath(spec, "1")]: phaseDoc({ pr: "A", tasks: [task({ done: true })] }),
      [phaseDocPath(spec, "3")]: phaseDoc({ id: "3", work: "setup", code: false }),
      [cardDocPath("c96")]: cardDoc({ id: "c96", coveredBy: [spec] }),
    };
    const page = pageModel(pageInputs(docs));
    const card = JSON.parse(pageJson(page, "c96")).card;
    expect(card.work).toEqual(["code", "setup"]);
    expect(card.phases.map((p: { square: string }) => p.square)).toEqual(["merged", "doing", "todo"]);
    const snapshot = cardSheet(page, card, PAGE_NOW, true);
    for (const text of [snapshot, planView(page, PAGE_NOW, true), renderApp(page).html]) {
      expect(text).toContain("schedule-fixes: 1 merged, 1 moving, 1 no code");
    }
    expect(snapshot).toContain("merged · awaiting release");
    expect(snapshot).toContain("waits on q12");
    expect(snapshot).not.toContain("<form");
  });

  test("words from the record are escaped", () => {
    const docs = { ...pageDocs(), [cardDocPath("c99")]: cardDoc({ id: "c99", title: `<img src=x onerror="alert(1)">`, status: "doing" }) };
    const page = renderPage(pageModel(pageInputs(docs)));
    expect(page).not.toContain("<img src=x");
    expect(page).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  test("the pushed render is the app part and the title", () => {
    const app = renderApp(model);
    expect(app.title).toBe(`(${model.needs.mine}) Live board · crm`);
    expect(html).toContain(app.html);
    expect(app.html).not.toContain("<script");
  });
});

test("with no record: an honest empty page", () => {
  const inputs = boardInputs([]);
  const html = renderPage(buildPageModel(runtimeInputs(inputs), { people: [], now: PAGE_NOW }));
  expect(html).toContain(`<div class="notice">The board is off here`);
  expect(html).toContain("Nothing waits on anyone.");
  expect(html).toContain("No projects yet");
  expect(html).toContain("<title>Live board · crm</title>");
});

test("Plan clamps a tag's summary to three lines and keeps the whole of it on hover", () => {
  const model = pageModel();
  const long = "Pass sync ".repeat(80).trim();
  const html = renderApp({ ...model, plan: model.plan.map((row, index) => (index === 0 ? { ...row, waits: 0, reason: long } : row)) }).html;
  expect(html).toContain(`<span class="reason" title="${long}">${long}</span>`);
  expect(STYLES).toMatch(/\.pn \.reason \{[^}]*-webkit-line-clamp: 3;/);
});

test("every style block is closed, so no rule hides inside a phone-only query", () => {
  const css = STYLES.replace(/\/\*[\s\S]*?\*\//g, "");
  let depth = 0;
  let lowest = 0;
  for (const char of css) {
    depth += char === "{" ? 1 : char === "}" ? -1 : 0;
    lowest = Math.min(lowest, depth);
  }
  expect({ depth, lowest }).toEqual({ depth: 0, lowest: 0 });
});

test("Now: the box lists the viewer's rows, so the shown rows and 'N more' add up to its count; others' rows fold apart", () => {
  const model = pageModel();
  const row = (title: string, owner?: string) => ({ kind: "overdue" as const, mark: "!" as const, title, detail: "", late: true, spec: "checkout", ...(owner ? { owner } : {}) });
  const rows = [row("t1", "Taras"), row("a1"), row("a2", "Anton"), row("a3"), row("a4"), row("a5"), row("t2", "Taras")];
  const html = renderApp({ ...model, needs: { rows, mine: 5, others: [{ person: "Taras", count: 2 }] } }).html;
  const box = html.split(`<div class="needs">`)[1]?.split(`<div class="lane">`)[0] ?? "";
  expect(box).toContain(`<b>5</b><span>need you</span>`);
  expect(box.split(`data-id="needs-more"`)[0]?.match(/class="ny late"/g)).toHaveLength(3);
  expect(box).toContain(`<summary class="fold">2 more<i class="chev"></i></summary>`);
  expect(box).toContain(`<details class="folded others" data-id="needs-others"><summary class="fold">Waiting on others · 2<i class="chev"></i></summary>`);
  expect(box.split(`data-id="needs-others"`)[0]).not.toContain("t1");
});

test("Now: a box with only other people's rows says nothing waits on you", () => {
  const model = pageModel();
  const html = renderApp({ ...model, needs: { rows: [{ kind: "overdue", mark: "!", title: "t1", detail: "", late: true, owner: "Taras" }], mine: 0, others: [{ person: "Taras", count: 1 }] } }).html;
  expect(html).toContain(`<p class="empty">Nothing waits on you.</p>`);
});

test("only a question on the record gets answer buttons: a park in files has nothing to save to", () => {
  const model = pageModel();
  const park = { kind: "question" as const, mark: "Q" as const, title: "Ship it Friday?", detail: "checkout · phase 2", late: false, spec: "checkout" };
  const html = renderApp({ ...model, needs: { ...model.needs, rows: [park] } }).html;
  expect(html).toContain("Ship it Friday?");
  expect(html.split('data-view="plan"')[0]).not.toContain("<form");
});
