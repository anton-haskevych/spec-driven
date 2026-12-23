import { expect, test } from "bun:test";
import { backlogCardIntent, importCardPlan } from "../cards/backlog-card";
import { viewOf } from "./fake-record";
import { slug } from "./planning-fixture";
import { cardDoc, sourceDoc } from "./record-factories";
import { parseBacklogItem } from "../backlog/items";

const words = "  Keep both  discounts.\n\tShow zero  \n";
const day = "2026-12-12";

test("import writes the original quote once and refuses a second card for the same source", () => {
  const path = "docs/specs/_backlog/" + slug + ".md";
  const item = parseBacklogItem(path, slug, "---\ntitle: Cart totals\n---\n" + words + "\n")!;
  const plan = importCardPlan(backlogCardIntent(item, path, day, [slug]));
  expect(plan(viewOf({}))).toMatchObject({ ops: [
    { doc: { coveredBy: [slug] } }, { doc: { role: "origin", quote: words, ref: path } },
  ] });
  const existing = viewOf({ "cards/0/c1.json": cardDoc({ id: "c1" }),
    "sources/c1/a.json": sourceDoc({ card: "c1", app: "backlog", ref: path }) });
  expect(plan(existing)).toEqual({ refused: path + " is already card c1" });
});

test("only file framing is removed and whitespace alone is still empty", () => {
  const body = (value: string) => parseBacklogItem("a.md", "a", "---\r\ntitle: A\r\n---\r\n" + value)?.body;
  expect(body("  x  \r\ny  \r\n")).toBe("  x  \r\ny  ");
  expect(body("  x  ")).toBe("  x  ");
  expect(body(" \r\n\t ")).toBe("");
});
