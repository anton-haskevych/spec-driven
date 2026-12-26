import { describe, expect, test } from "bun:test";
import { cardSheet } from "../page/render-card";
import { renderPage } from "../page/render";
import { runtimeSession, claimant } from "./runtime-claim-factories";
import { runtimeInputs } from "./board-runtime-factories";
import { buildPageModel } from "../page/model";
import { dueWord } from "../page/due";
import { boardInputs } from "./board-factories";
import { cardDocPath, tagDocPath } from "../cards/paths";
import { PAGE_NOW, pageDocs, pageInputs, pageModel } from "./page-fixture";
import { phaseDocPath } from "../plan/kinds";
import { cardDoc, phaseDoc, tagDoc, task } from "./record-factories";

describe("the page model", () => {
  const model = pageModel();
  const card = (id: string) => model.cards.find((each) => each.id === id);

  test("a card in full: covering phases with squares and titles, origin quote, waiting question, copy line", () => {
    expect(card("c90")).toMatchObject({
      stage: "moving",
      phases: [
        { spec: "schedule-fixes", id: "2", title: "Filter labels", stage: "doing", square: "doing" },
        { spec: "schedule-fixes", id: "3", title: "Teachers pick", stage: "todo", square: "todo" },
      ],
      origin: { quote: "I like having the Upcoming Events … now it doesn't show.", person: "Chasity", app: "imessage" },
      otherSources: 1,
      question: { id: "q12", phase: "3", recommend: "No reset" },
      who: [{ person: "Anton", writing: true }],
    });
    expect(card("c90")?.question?.version).toMatch(/^[0-9a-f]{40}$/);
    expect(card("c90")?.copy).toBe('Card c90 "Filters say what they hide" (Schedule fixes, p0, code), open, covered by schedule-fixes#2-3, waits on question q12 (schedule-fixes). Tell me where it stands and what is next.');
  });

  test("a deployed phase is live, a done card is done and finished today, a dropped card counts nowhere", () => {
    expect(card("c92")).toMatchObject({ stage: "done", phases: [{ id: "1", stage: "live", square: "live" }] });
    expect(model.finishedToday).toEqual(["c92"]);
    expect(model.moving).toEqual(["c90"]);
    expect(model.totals).toEqual({ done: 1, all: 4 });
  });

  test("merged code and completed setup have distinct squares and only release permits closing", () => {
    const tasks = [task({ done: true })];
    const docs = { ...pageDocs(),
      [phaseDocPath("schedule-fixes", "1")]: phaseDoc({ id: "1", pr: "A", tasks }),
      [phaseDocPath("schedule-fixes", "2")]: phaseDoc({ id: "2", work: "setup", code: false, tasks }),
      [cardDocPath("c95")]: cardDoc({ id: "c95", coveredBy: ["schedule-fixes#1-2"] }),
    };
    const page = pageModel(pageInputs(docs));
    expect(page.cards.find(c => c.id === "c95")?.phases).toMatchObject([
      { stage: "merged", square: "merged" }, { stage: "done", square: "done" },
    ]);
    expect(renderPage(page)).toContain('<span class="st merged">merged · awaiting release</span>');
    expect(page.needs.rows.some(row => row.card === "c95")).toBeFalse();
    expect(page.needs.rows.find(row => row.card === "c92")?.kind).toBe("card-open");
  });

  test("a card covering a whole spec says so; a spec it also names by phase is still whole", () => {
    const docs = { ...pageDocs(), [cardDocPath("c96")]: cardDoc({ id: "c96", title: "All of it", status: "doing", coveredBy: ["schedule-fixes", "schedule-fixes#2"] }) };
    const whole = pageModel(pageInputs(docs)).cards.find((each) => each.id === "c96");
    expect(whole).toMatchObject({ whole: ["schedule-fixes"] });
    expect(whole?.phases.map((phase) => phase.id)).toEqual(["1", "2", "3"]);
    expect(card("c90")?.whole).toEqual([]);
  });

  test("an ended card carries how it ended and its note; it has no deadline", () => {
    expect(card("c92")).toMatchObject({ closed: { at: "2026-11-13T09:00:00-08:00", by: "Anton", why: "merged" }, note: "Spec: schedule-fixes | Items: featured row", due: { kind: "none" } });
    expect(card("c94")).toMatchObject({ status: "dropped", closed: { at: "2026-11-10", by: "Anton", why: "no" } });
  });

  test("needs you: the record's question with its id and version first, then the board's rows in its own words", () => {
    expect(model.needs.rows[0]).toMatchObject({ kind: "question", mark: "Q", title: "Reset the Teachers pick each morning?", detail: "schedule-fixes · phase 3", owner: "Anton", question: { id: "q12" } });
    expect(model.needs.rows.filter((row) => row.kind === "question")).toHaveLength(1);
    const docs = { ...pageDocs(), [cardDocPath("c95")]: cardDoc({ id: "c95", title: "Keep events visible", coveredBy: ["schedule-fixes#1"], assignee: "Taras" }) };
    expect(pageModel(pageInputs(docs)).needs.rows[1]).toEqual({ kind: "card-close", mark: "C", title: "Card c95 can close: schedule-fixes#1 complete", detail: "Keep events visible → verify the request and close with evidence", late: false, owner: "Taras", card: "c95" });
  });

  test("the viewer's count, and the other person's beside it", () => {
    const taras = pageModel(undefined, "Taras");
    expect(taras.needs.others).toContainEqual({ person: "Anton", count: 1 });
    expect(model.needs.mine).toBe(model.needs.rows.length);
  });

  test("one person spelled several ways is one count, matched as owners are", () => {
    const close = (id: string, assignee: string) => cardDoc({ id, title: id, coveredBy: ["schedule-fixes#1"], assignee });
    const docs = { ...pageDocs(), [cardDocPath("c95")]: close("c95", "Taras"), [cardDocPath("c96")]: close("c96", "Taras Korpach"), [cardDocPath("c97")]: close("c97", "taras") };
    expect(pageModel(pageInputs(docs)).needs.others).toEqual([{ person: "Taras", count: 3 }]);
  });

  test("sessions: writing now, and quiet with unpushed commits reads silent", () => {
    expect(model.sessions).toMatchObject([
      { person: "Anton", spec: "schedule-fixes", phase: "2", app: "Codex", state: "writing" },
      { person: "Taras", spec: "import", state: "silent", unsaved: { ahead: 3, edited: 0 } },
    ]);
    expect(card("c92")?.sessions).toEqual([]);
    expect(model.people.map((person) => [person.name, person.hue])).toEqual([["Anton", 0], ["Taras", 1]]);
  });

  test("reserved tags give cards their own kind without creating projects or losing unranked cards", () => {
    const docs = { ...pageDocs(),
      [tagDocPath("Work: setup")]: tagDoc({ name: "Work: setup", priority: "p0" }),
      [cardDocPath("c95")]: cardDoc({ id: "c95", tags: ["WORK: setup"], commitment: "promised" }),
      [cardDocPath("c96")]: cardDoc({ id: "c96", tags: ["Area", "Work: design", "Work: code"] }),
      [cardDocPath("c97")]: cardDoc({ id: "c97", tags: ["Area", "Work: setup"], coveredBy: ["schedule-fixes#2"] }),
      [cardDocPath("c98")]: cardDoc({ id: "c98", tags: ["Work: code"], commitment: "promised" }),
      [cardDocPath("c99")]: cardDoc({ id: "c99", tags: ["Work: setup"] }),
      [cardDocPath("c100")]: cardDoc({ id: "c100", tags: ["Work: code"], commitment: "idea" }),
    };
    const model = pageModel(pageInputs(docs));
    const card = (id: string) => model.cards.find(c => c.id === id);
    expect(model.plan.map(r => r.tag)).toEqual(["Schedule fixes", "Area", "No tag"]);
    expect(model.plan.at(-1)).toMatchObject({ open: ["c93", "c95", "c98"], counts: { code: 1, noCode: 1, unknown: 1 } });
    expect(model.board.cards?.unranked).toEqual(["c96", "c99", "c100"]);
    expect(model.totals).toEqual({ done: 1, all: 10 });
    const sheet = cardSheet(model, card("c100")!, PAGE_NOW);
    expect(sheet).toContain('class="tag">code</span>');
    expect(sheet).not.toContain(">idea</span>");
    expect(card("c95")?.work).toEqual(["setup"]);
    expect(card("c96")?.workProblem).toContain("Choose only one");
    expect(card("c97")?.work).toEqual(["setup"]);
    expect(card("c90")?.work).toEqual(["code"]);
    expect(card("c92")?.work).toBeUndefined();
    const html = renderPage(model);
    expect(html).not.toMatch(/data-(filter|id)="(?:tag:)?work:/i);
    expect(html).toContain('class="total" title="1 done, 2 moving, 2 code, 2 no code, 3 unclassified"');
    const fold = html.match(/<details [^>]*data-id="unranked"[^>]*>.*?<\/details>/)?.[0] ?? "";
    expect(fold).toContain("Not ranked (3)");
    expect(fold).toContain("Choose only one");
    expect(fold).toContain(">code</span>");
    expect(fold).toContain(">set up</span>");
    expect(html).toContain(">1 code</span>");
    expect(html).toContain(">1 no code</span>");
    expect(html).toContain(">set up</span>");
  });

  test("Plan: a row per tag, P0 first, with its reason, counts, panels per covering spec, Open and Done", () => {
    expect(model.plan.map((row) => row.tag)).toEqual(["Schedule fixes", "No tag"]);
    expect(model.plan[0]).toMatchObject({
      priority: "p0",
      reason: "Students can't find their classes",
      counts: { done: 1, moving: 1, unknown: 1 },
      due: { kind: "late", text: "overdue Nov 12" },
      waits: 1,
      unfolded: true,
      closed: false,
      panels: [{ spec: "schedule-fixes", session: { person: "Anton" }, cards: ["c90"] }],
      open: ["c91"],
      done: ["c92"],
    });
    expect(model.plan[1]).toMatchObject({ tag: "No tag", untagged: true, open: ["c93"], who: [{ person: "Taras", writing: false }] });
  });

  test("Plan hides a tag no open or done card carries: one with no cards, or only dropped ones", () => {
    const docs = { ...pageDocs(), [cardDocPath("c97")]: cardDoc({ id: "c97", title: "Gone", status: "dropped", tags: ["Card fee"], closed: { at: "2026-11-10", by: "Anton", why: "no" } }) };
    expect(pageModel(pageInputs(docs)).plan.map((row) => row.tag)).not.toContain("Card fee");
  });

  test("the board rides along untouched", () => {
    expect(model.board.version).toBe(4);
    expect(model.tip).toBe("t1");
    expect(model.notice).toBeUndefined();
  });
});

test("with no record the page says why it is empty", () => {
  const inputs = boardInputs([]);
  const empty = buildPageModel(runtimeInputs(inputs), { people: [], now: PAGE_NOW });
  expect(empty.notice).toStartWith("The board is off here");
  expect(empty.cards).toEqual([]);
  expect(empty.plan).toEqual([]);
});

test("deadline words", () => {
  expect(dueWord(undefined, PAGE_NOW)).toEqual({ kind: "none", text: "no deadline yet" });
  expect(dueWord("2026-11-12", PAGE_NOW)).toMatchObject({ kind: "late", text: "overdue Nov 12" });
  expect(dueWord("2026-11-13", PAGE_NOW)).toMatchObject({ kind: "soon", text: "today" });
  expect(dueWord("2026-11-14", PAGE_NOW)).toMatchObject({ kind: "soon", text: "tomorrow" });
  expect(dueWord("2026-11-17", PAGE_NOW)).toMatchObject({ kind: "date", text: "Nov 17" });
});

test("recent reports alone never light up a card or another phase", () => {
  const inputs = pageInputs();
  inputs.sessionDocs = inputs.sessionDocs.map(doc => ({ ...doc, lastWriteAt: PAGE_NOW.toISOString() }));
  const page = buildPageModel(runtimeInputs(inputs, { prs: { ok: true, value: [] } }), { now: PAGE_NOW, people: [] });
  expect(page.sessions.map(s => s.state)).toEqual(["quiet", "quiet"]);
  expect(page.cards.find(c => c.id === "c90")?.who[0]?.writing).toBe(false);
  expect(renderPage(page)).toContain("last reported &lt;1m");
  const review = buildPageModel(runtimeInputs(inputs, {
    prs: { ok: true, value: [] }, worktreePaths: ["/repo"],
    sessionDocs: inputs.sessionDocs.map(doc => ({ ...doc, mode: "review" })),
    snapshot: { sessions: [runtimeSession(claimant, { status: "busy" })], coverage: [{ source: claimant.source, state: "complete" }] },
  }), { now: PAGE_NOW, people: [] });
  expect(review.sessions[0]).toMatchObject({ mode: "review", state: "writing" });
  expect(review.cards.some(c => c.who.some(w => w.writing))).toBeFalse();
});

test("the sheet keeps a legacy card without a commitment badge", () => {
  const model = pageModel(pageInputs({ [cardDocPath("c8")]: cardDoc({ id: "c8", title: "Renewals", commitment: "idea" }) }));
  const html = cardSheet(model, model.cards[0]!, PAGE_NOW);
  expect(html).toContain("Renewals");
  expect(html).not.toContain('class="tag');
});
