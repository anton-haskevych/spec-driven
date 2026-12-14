import { test, expect } from "bun:test";
import { ideaCardEdit, validIdeaCard } from "../cards/idea";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { parseIdeaCardRequest } from "../runtime/codex/idea-card-request";
import { viewOf } from "./fake-record";
import { cardDoc, sourceDoc } from "./record-factories";

const actor = { ref: { source: LOCAL_CODEX, id: "writer" }, host: "fixture" };
const tip = { kind: "at", sha: "f".repeat(40) } as const;
const request = { action: "card-idea", title: "Cart", quote: "Keep both.", at: "2026-12-12", turn: "a",
  generation: crypto.randomUUID(), expectedTip: tip.sha } as const;
const data = { [META_PATH]: { layout: RECORD_LAYOUT } };

test("an idea cannot claim another actor's source, write against an older tip or inject coverage", () => {
  const other = { ...actor, ref: { ...actor.ref, id: "other" } };
  const view = viewOf({ ...data, [cardDocPath("c1")]: cardDoc({ id: "c1" }),
    [sourceDocPath("c1", "a")]: { ...sourceDoc({ card: "c1", quote: "  Keep both.\r\n" }), actor: other } }, tip);
  expect(ideaCardEdit(view, request, actor)).toEqual({ refused: expect.stringContaining("existing") });
  expect(ideaCardEdit(viewOf(data), request, actor)).toHaveProperty("refused");
  for (const extra of [{ actor }, { covers: ["alpha"] }, { quote: "private@example.com" }])
    expect(validIdeaCard({ ...request, ...extra })).toBeFalse();
  const args = ["card", "add", request.title, "--quote", request.quote, "--commitment", "idea"];
  for (const command of [[...args, "--cover", "alpha"], ["reply", ...args], args.with(6, "asked")])
    expect(parseIdeaCardRequest(command)).toBeUndefined();
});
