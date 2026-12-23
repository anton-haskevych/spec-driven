import { expect, test } from "bun:test";
import { ideaQuestion } from "../backlog/idea-intent";

test("clear ideas keep original words, while edits, missing targets and duplicate quotes need a decision", () => {
  const idea = { title: "Discounts", quote: "  Show both.\r\n " };
  expect(ideaQuestion(idea)).toBeUndefined();
  for (const quote of ["", "that", "close cart fixed", "Drop cart", "archive this", "edit totals", "prep cart", "don't save this"])
    expect(ideaQuestion({ ...idea, quote })).toContain("?");
  for (const other of [{ title: "discounts", quote: "Other" }, { title: "Other", quote: "Show both." }])
    expect(ideaQuestion(idea, [other])).toContain("existing");
});

