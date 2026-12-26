import { expect, test } from "bun:test";
import { renderBoard } from "../board/render";
import { cardCommand } from "../commands/card";
import { portfolioTable } from "../commands/list";
import { renderApp } from "../page/render";
import { fakeCheckout, phaseDeps } from "./command-deps";
import { seedRecord, viewOf } from "./fake-record";
import { pageInputs, pageModel } from "./page-fixture";
import { cardDoc } from "./record-factories";
import { createTree, withSettings } from "./tree";
import { BOARD_LAYOUT, META_PATH } from "../record/layout";

const docs = {
  [META_PATH]: { layout: BOARD_LAYOUT },
  "cards/0/c9.json": cardDoc({ id: "c9", status: "dropped", closed: { at: "2026-11-11", by: "Anton", why: "duplicate" } }),
  "cards/0/c1.json": cardDoc({ id: "c1", tags: ["Books", "Sales", "Work: setup"], title: "Print receipts" }),
  "cards/0/c2.json": cardDoc({ id: "c2", commitment: "idea", title: "Print invoices" }),
  "cards/0/c3.json": cardDoc({ id: "c3", commitment: "promised" }),
  "cards/0/c4.json": cardDoc({ id: "c4", assignee: "Anton" }),
  "cards/0/c5.json": cardDoc({ id: "c5", status: "doing" }),
  "cards/0/c6.json": cardDoc({ id: "c6", coveredBy: ["billing"] }),
  "cards/0/c7.json": cardDoc({ id: "c7", due: "2027-01-01" }),
  "cards/0/c8.json": cardDoc({ id: "c8", priority: "p3" }),
};
const visible = ["c3", "c4", "c5", "c6", "c7", "c8"];
const ids = (text: string) => [...text.matchAll(/\bc\d+\b/g)].map(match => match[0]).sort();

test("card list folds before grouping, expands each ID once and keeps filtered rows and JSON complete", async () => {
  const tree = createTree();
  try {
    withSettings(tree);
    const checkout = fakeCheckout({ commonDir: tree.root });
    seedRecord(checkout.record, docs);
    const deps = phaseDeps(checkout);
    const list = (...args: string[]) => cardCommand(tree.root, ["list", ...args], deps);
    const text = await list();
    expect(text).toContain("Not ranked (2)");
    expect(ids(text)).toEqual(visible);
    const expanded = await list("--unranked");
    expect(ids(expanded)).toEqual(["c1", "c2"]);
    expect(ids(await list("--all", "--unranked"))).toEqual(["c1", "c2"]);
    expect(expanded).toContain("work: setup");
    expect(ids(await list("--tag", "Books"))).toEqual(["c1"]);
    expect(JSON.parse(await list("--json")).cards).toHaveLength(8);
    const rows = JSON.parse(await list("--unranked", "--json")).cards;
    expect(rows.map((row: { card: { id: string } }) => row.card.id)).toEqual(["c1", "c2"]);
    expect(rows[0]).toMatchObject({ work: ["setup"], version: expect.any(String) });
  } finally { tree.cleanup(); }
});

test("board and table show the same ranked and active cards, while JSON and search include the pile", () => {
  const tree = createTree();
  try {
    const table = (...args: string[]) => portfolioTable(tree.root, args, "2026-12-26", undefined, viewOf(docs));
    const board = pageModel(pageInputs(docs)).board;
    expect(board.cards?.unranked).toEqual(["c1", "c2"]);
    for (const text of [renderBoard(board), table("table")]) {
      expect(text).toContain("Not ranked (2)");
      expect(ids(text)).toEqual(visible);
    }
    expect(ids(table("Print"))).toEqual(["c1", "c2"]);
    expect(JSON.parse(table("--json")).backlog.map((row: { slug: string }) => row.slug)).toContain("c1");
  } finally { tree.cleanup(); }
});

test("one collapsed pile links to complete sheets even for a card with multiple tags", () => {
  const model = pageModel(pageInputs(docs));
  expect(model.totals).toEqual({ all: 8, done: 0 });
  expect(model.plan.flatMap(row => [...row.open, ...row.panels.flatMap(panel => panel.cards)]).sort()).toEqual(visible);
  const html = renderApp(model).html;
  const fold = html.match(/<details [^>]*data-id="unranked"[^>]*>.*?<\/details>/)?.[0] ?? "";
  expect(fold).toContain("Not ranked (2)");
  expect(fold.split(">")[0]).not.toContain(" open");
  expect([...fold.matchAll(/href="#(c\d+)"/g)].map(match => match[1])).toEqual(["c1", "c2"]);
  expect(html).toContain('id="c1" data-view="card"');
});

test("only overdue cards without priority join p1, without acquiring a stored priority", async () => {
  const tree = createTree();
  try {
    withSettings(tree);
    const checkout = fakeCheckout({ commonDir: tree.root });
    const cards = {
      [META_PATH]: { layout: BOARD_LAYOUT },
      "cards/0/c1.json": cardDoc({ id: "c1", due: "2026-11-12" }),
      "cards/0/c2.json": cardDoc({ id: "c2", priority: "p2" }),
      "cards/0/c3.json": cardDoc({ id: "c3", priority: "p1", due: "2026-11-11" }),
      "cards/0/c4.json": cardDoc({ id: "c4", priority: "p0" }),
      "cards/0/c5.json": cardDoc({ id: "c5", due: "2026-11-13" }),
      "cards/0/c6.json": cardDoc({ id: "c6", priority: "p3", due: "2026-11-01" }),
      "cards/0/c7.json": cardDoc({ id: "c7", priority: "p1" }),
    };
    const tip = seedRecord(checkout.record, cards);
    const deps = phaseDeps({ ...checkout, now: () => new Date("2026-11-13T12:00:00Z") });
    const expected = ["c4", "c3", "c1", "c7", "c2", "c6", "c5"];
    const list = JSON.parse(await cardCommand(tree.root, ["list", "--json"], deps));
    expect(list.cards.map((row: { card: { id: string } }) => row.card.id)).toEqual(expected);
    expect(list.cards[2].card).not.toHaveProperty("priority");
    expect(checkout.record.tip).toBe(tip);
    const table = JSON.parse(portfolioTable(tree.root, ["--json"], "2026-11-13", undefined, viewOf(cards)));
    expect(table.backlog.map((row: { slug: string }) => row.slug)).toEqual(expected);
    expect(table.backlog[2]).not.toHaveProperty("priority");
    const model = pageModel(pageInputs(cards));
    expect(model.board.cards?.open.map(row => row.slug)).toEqual(expected);
    expect(model.plan[0]?.open).toEqual(expected);
  } finally { tree.cleanup(); }
});
