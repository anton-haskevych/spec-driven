import { expect, test } from "bun:test";
import { ideaQuestion } from "../backlog/idea-intent";

import { ideaCandidates } from "../backlog/idea-candidates";
import { createTree } from "./tree";

test("clear ideas keep original words, while edits, missing targets and duplicate quotes need a decision", () => {
  const idea = { title: "Discounts", quote: "  Show both.\r\n " };
  expect(ideaQuestion(idea)).toBeUndefined();
  for (const quote of ["", "that", "close cart fixed", "Drop cart", "archive this", "edit totals", "prep cart", "don't save this"])
    expect(ideaQuestion({ ...idea, quote })).toContain("?");
  for (const other of [{ title: "discounts", quote: "Other" }, { title: "Other", quote: "Show both." }])
    expect(ideaQuestion(idea, [other])).toContain("existing");
});

test("duplicate checks include open file-backed specs and intact backlog quotes", () => {
  const tree = createTree();
  try {
    tree.write("docs/specs/_backlog/first.md", "---\ntitle: First\n---\n  Keep both.\n");
    tree.write("docs/specs/cart/CLAUDE.md", "---\nstatus: active\n---\n# Cart\n");
    const candidates = ideaCandidates(tree.root);
    expect(candidates).toContainEqual({ title: "First", quote: "  Keep both." });
    expect(ideaQuestion({ title: "Cart", quote: "Change it." }, candidates)).toContain("existing");
  } finally { tree.cleanup(); }
});
