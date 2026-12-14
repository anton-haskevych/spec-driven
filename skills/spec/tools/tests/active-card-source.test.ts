import { expect, test } from "bun:test";
import { cardSourceText, selectedActiveCard, validCardSourceRequest } from "../runtime/claude/active-card-source";
import { sourceDoc } from "./record-factories";

const quote = 'Keep  "both" events.';
const request = { action: "card-source", args: ["card", "source", "c1", "--quote", quote,
  "--app", "mail", "--at", "2026-12-01", "--ref", "message 7"] } as const;

test("Claude planning accepts source data only and keeps the native quote exact", () => {
  const input = { ...request, args: [...request.args] };
  expect(validCardSourceRequest(input)).toBeTrue();
  expect(cardSourceText(input)).toBe("card source c1 " + quote);
  for (const extra of [{ actor: "other" }, { mode: "prep" }, { approved: true }, { expectedTip: "a".repeat(40) },
    { args: [...request.args, "--role", "origin"] }, { args: [...request.args, "--session", "other"] }]) {
    expect(validCardSourceRequest({ ...request, ...extra })).toBeFalse();
  }
});

test("an imported selection cannot mint active Claude card authority", () => {
  const operation = { action: "card-source", generation: crypto.randomUUID(), expectedTip: "a".repeat(40),
    cardVersion: "b".repeat(40), source: sourceDoc({ card: "c1", role: "mention", quote }) } as const;
  expect(selectedActiveCard({ kind: "active-claude-card-source" }, operation)).toBeUndefined();
});
