import { expect, test } from "bun:test";
import { backlogCardIntent, importCardPlan } from "../cards/backlog-card";
import { parseFrontmatter } from "../core/frontmatter";
import { archiveIdea, ideaEdit, promotion } from "../runtime/codex/planning-entry-local";
import { planningAuthor } from "./codex-planning-fixture";
import { viewOf } from "./fake-record";
import { dir, slug } from "./planning-fixture";
import { cardDoc, sourceDoc } from "./record-factories";
import { createTree } from "./tree";
import { parseBacklogItem } from "../backlog/items";

const words = "  Keep both  discounts.\n\tShow zero  \n";
const day = "2026-12-12";

function captured() {
  const tree = createTree();
  const { scope } = planningAuthor(tree.root, "/original");
  const edit = ideaEdit(scope, words, "Cart totals");
  if (!edit) throw Error("Missing capture");
  tree.write(edit.path, edit.text);
  return { scope, edit, cleanup: tree.cleanup };
}

test("promotion keeps indentation, trailing spaces and the author's last newline", () => {
  const { scope, edit, cleanup } = captured();
  try {
    const edits = promotion(scope, "Brief", day);
    const product = edits?.find(e => e.path === dir + "/product-brief.md");
    expect(product).toBeDefined();
    expect(product?.text).toBe("Brief\n\n## Original idea\n\n  Keep both  discounts.\n\tShow zero  \n\n");
    expect(ideaEdit(scope, words, "Cart totals")).toBeUndefined();
    expect(edits).toContainEqual({ path: edit.path, before: edit.text });
  } finally { cleanup(); }
});

test.each(["close", "drop", "promote"] as const)("%s preserves the complete captured body", action => {
  const { scope, edit, cleanup } = captured();
  try {
    const move = archiveIdea(scope, action === "promote" ? { action } : { action, reason: "fixed in a3f9c21" });
    expect(move?.remove.before).toBe(edit.text);
    const resolution = { close: "fixed in a3f9c21", drop: "dropped — fixed in a3f9c21", promote: "promoted → " + dir + "/" };
    expect(parseFrontmatter(move!.archive.text)).toMatchObject({
      kind: "ok", data: { resolution: resolution[action] }, body: words + "\n",
    });
  } finally { cleanup(); }
});

test("import writes the original quote once and refuses a second card for the same source", () => {
  const { edit, cleanup } = captured();
  try {
    const item = parseBacklogItem(edit.path, slug, edit.text)!;
    const plan = importCardPlan(backlogCardIntent(item, edit.path, day, [slug]));
    expect(plan(viewOf({}))).toMatchObject({ ops: [
      { doc: { coveredBy: [slug] } }, { doc: { role: "origin", quote: words, ref: edit.path } },
    ] });
    const existing = viewOf({ "cards/0/c1.json": cardDoc({ id: "c1" }),
      "sources/c1/a.json": sourceDoc({ card: "c1", app: "backlog", ref: edit.path }) });
    expect(plan(existing)).toEqual({ refused: edit.path + " is already card c1" });
  } finally { cleanup(); }
});

test("only file framing is removed and whitespace alone is still empty", () => {
  const body = (value: string) => parseBacklogItem("a.md", "a", "---\r\ntitle: A\r\n---\r\n" + value)?.body;
  expect(body("  x  \r\ny  \r\n")).toBe("  x  \r\ny  ");
  expect(body("  x  ")).toBe("  x  ");
  expect(body(" \r\n\t ")).toBe("");
});

test.each(["\n", "\r\n"])("an appended quote uses the file framing %j without losing a final CR", newline => {
  const tree = createTree();
  try {
    const { scope } = planningAuthor(tree.root, "/original");
    const path = "docs/specs/_backlog/" + slug + ".md";
    const start = ["---", "title: Cart", "---", "First", ""].join(newline);
    tree.write(path, start);
    const appended = ideaEdit(scope, "  Next\r");
    expect(appended?.text).toBe(start + "  Next\r" + newline);
    tree.write(path, appended!.text);
    const product = promotion(scope, "Brief", day)?.find(edit => edit.path === dir + "/product-brief.md");
    expect(product?.text).toBe("Brief\n\n## Original idea\n\nFirst" + newline + "  Next\r\n");
  } finally { tree.cleanup(); }
});
