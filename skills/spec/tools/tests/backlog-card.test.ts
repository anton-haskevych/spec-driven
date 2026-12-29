import { parseBacklogItem } from "../backlog/items";
import { describe, expect, test } from "bun:test";
import type { BacklogItem } from "../backlog/items";
import { backlogIndex, remainingFiles } from "../cards/backlog-origin";
import { backlogCardIntent, importCardPlan } from "../cards/backlog-card";
import type { RecordPlan } from "../record/write";
import { viewOf } from "./fake-record";
import { cardDoc, sourceDoc } from "./record-factories";

const AT = "2026-11-13T10:00:00-08:00";
const REF = "docs/specs/_backlog/organizer-accounts.md";
const ITEM: BacklogItem = {
  file: `/repo/${REF}`,
  slug: "organizer-accounts",
  title: "Organizer accounts for the directory",
  body: "Organizers log into our directory and manage their own listing.",
  tags: ["competitions"],
  priority: "p2",
  due: "2026-12-15",
  created: "2026-09-23T19:00:00-07:00",
};

function linesOf(plan: (see: (line: string) => void) => RecordPlan, view: ReturnType<typeof viewOf>) {
  let line: string | undefined;
  const result = plan((seen) => (line = seen))(view);
  return { result, line };
}

describe("backlogCardIntent", () => {
  test("an imported file becomes an asked card: its body is the quote, the file is where it was heard", () => {
    expect(backlogCardIntent(ITEM, REF, AT, ["my-spec"])).toEqual({
      title: ITEM.title,
      commitment: "asked",
      priority: "p2",
      due: "2026-12-15",
      tags: ["competitions"],
      coveredBy: ["my-spec"],
      at: AT,
      origin: { app: "backlog", occurredAt: "2026-09-23T19:00:00-07:00", quote: ITEM.body, ref: REF },
    });
  });

  test("an empty body quotes the title; no created date is now", () => {
    const intent = backlogCardIntent({ ...ITEM, body: "", created: undefined, priority: undefined, due: undefined }, REF, AT, []);
    expect(intent.origin).toEqual({ app: "backlog", occurredAt: AT, quote: ITEM.title, ref: REF });
    expect(intent).not.toHaveProperty("priority");
    expect(intent).not.toHaveProperty("coveredBy");
  });
});

describe("importCardPlan", () => {
  test("adds the card with its origin in one batch", () => {
    const { line, result } = linesOf((see) => importCardPlan(backlogCardIntent(ITEM, REF, AT, []), see), viewOf({ "cards/0/c4.json": cardDoc({ id: "c4" }) }));
    expect(line).toBe("card: c5 added (asked · p2 · tags: competitions)");
    expect(result).toMatchObject({ ops: [{ path: "cards/0/c5.json", doc: { commitment: "asked" } }, { path: "sources/c5/a.json", doc: { quote: ITEM.body, ref: REF } }] });
  });

  test("a file another session already imported is refused with that card's id", () => {
    const view = viewOf({ "cards/0/c4.json": cardDoc({ id: "c4" }), "sources/c4/a.json": sourceDoc({ card: "c4", app: "backlog", ref: REF, quote: ITEM.body }) });
    expect(importCardPlan(backlogCardIntent(ITEM, REF, AT, []))(view)).toEqual({ refused: `${REF} is already card c4` });
  });
});

describe("the card table", () => {
  test("only a proven source blob disappears, even when two numbers mask alike", () => {
    const view = viewOf({ "cards/0/c4.json": cardDoc({ id: "c4" }), "sources/c4/a.json": sourceDoc({ card: "c4", app: "backlog", ref: REF, quote: "Run [number]" }) });
    const first = { ...ITEM, body: "Run 12345678901", version: "original" };
    const other = { ...first, body: "Run 12345678902", version: "different" };
    const evidence = new Map([["c4", { version: "original" }]]);
    expect(remainingFiles([first, other], backlogIndex(view), "/repo", [], evidence)).toEqual([other]);
  });
});

test("import refuses incompatible work tags from a backlog file", () => {
  const item = { ...ITEM, tags: ["WORK: setup", "Work: code"] };
  expect(importCardPlan(backlogCardIntent(item, REF, AT, []))(viewOf({}))).toEqual({ refused: expect.stringContaining("one work kind") });
});

test("a mention with a file path neither hides the file nor blocks import", () => {
  const view = viewOf({
    "cards/0/c4.json": cardDoc({ id: "c4" }),
    "sources/c4/a.json": sourceDoc({ card: "c4", role: "mention", app: "backlog", ref: REF, quote: ITEM.body }),
  });
  expect(remainingFiles([ITEM], backlogIndex(view), "/repo")).toEqual([ITEM]);
  expect(importCardPlan(backlogCardIntent(ITEM, REF, AT, []))(view)).toMatchObject({ ops: [{ path: "cards/0/c5.json" }, { path: "sources/c5/a.json" }] });
});

test("a colon title and long IDs survive import with only card text masked", () => {
  const text = "---\r\ntitle: Run: 1234567890 failed\r\ntags: [build]\r\n---\r\n  See 999999999 and 123456789012.\r\ntitle: Body: stays  \r\n";
  const item = parseBacklogItem(REF, "build", text);
  expect(item).toMatchObject({ title: "Run: 1234567890 failed", tags: ["build"] });
  const plan = importCardPlan(backlogCardIntent(item!, REF, AT, []));
  expect(plan(viewOf({}))).toMatchObject({ ops: [
    { doc: { title: "Run: [number] failed", tags: ["build"] } },
    { doc: { quote: "  See 999999999 and [number].\r\ntitle: Body: stays  ", ref: REF } },
  ] });
});
