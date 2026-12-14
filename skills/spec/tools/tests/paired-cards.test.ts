import { expect, test } from "bun:test";
import { hostname } from "node:os";
import { managedSourcePlan, pinnedCardProblem, readManagedSource } from "../cards/intents";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { blobVersion, serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import type { InstalledSelection } from "../runtime/codex/installed-selection";
import { runPairedCard, type PairedCard } from "../runtime/codex/paired-cards";
import { viewOf } from "./fake-record";
import { cardDoc, sourceDoc } from "./record-factories";

const card = cardDoc();
const generation = crypto.randomUUID();
const expectedTip = "a".repeat(40);
const cardVersion = blobVersion(serializeDoc(card));
const actor = { ref: { id: "writer", source: LOCAL_CODEX }, host: hostname() };
const source = sourceDoc({ role: "evidence", quote: "Confirmed." });
const intent = { source, generation, cardVersion, actor };
const data = {
  [META_PATH]: { layout: RECORD_LAYOUT },
  [cardDocPath(card.id)]: card,
  [sourceDocPath(card.id, "a")]: sourceDoc(),
};

test("an original managed quote can follow a different source, but paired replay requires the approved tip", () => {
  const moved = viewOf({ ...data, [sourceDocPath(card.id, "b")]: sourceDoc({ role: "mention" }) },
    { kind: "at", sha: "b".repeat(40) });
  expect(readManagedSource(intent)).toEqual(intent);
  expect(readManagedSource({ ...intent, expectedTip, source: { ...source, quote: source.quote + " " } })).toBeUndefined();
  expect(managedSourcePlan(intent)(moved)).toMatchObject({ ops: [
    { op: "create", path: sourceDocPath(card.id, "c"), doc: { ...source, actor } },
  ] });
  expect(managedSourcePlan({ ...intent, expectedTip })(moved)).toMatchObject({ refused: expect.stringContaining("changed") });
  expect(readManagedSource({ ...intent, expectedTip: "HEAD" })).toBeUndefined();
});

test("an ambiguous card, quote, origin, or actor blocks both edits and source replay", () => {
  const mention = sourceDoc({ role: "mention" });
  const b = sourceDocPath(card.id, "b");
  for (const extra of [
    { ["cards/00/" + card.id + ".json"]: card },
    { [b]: sourceDoc({ quote: "Another origin." }) },
    { [b]: mention, [sourceDocPath(card.id, "c")]: { ...mention, ref: "another" } },
    { [b]: mention, [sourceDocPath(card.id, "c")]: { ...mention, quote: " " + mention.quote } },
    { [b]: { ...mention, actor: { ...actor, host: "" } } },
    { [b]: { ...mention, card: "c2" } },
  ]) {
    const view = viewOf({ ...data, ...extra }, { kind: "at", sha: expectedTip });
    expect(pinnedCardProblem(view, card.id, cardVersion, expectedTip)).toBeDefined();
    expect(managedSourcePlan({ ...intent, expectedTip })(view)).toHaveProperty("refused");
  }
});

test("unapproved fields, missing prior versions or supplied attribution stop before writer selection", async () => {
  const calls: string[] = [];
  const input: InstalledSelection = {
    expectedOwn: actor.ref, executionPath: "/package/skills/spec/SKILL.md", revision: "sha256:" + "a".repeat(64), cwd: "/fixture",
    async read() { calls.push("select"); throw Error("unexpected selection"); },
  };
  const add = { action: "card-source", generation, cardVersion, expectedTip, source } as const;
  const edit = { action: "card-update", generation, cardVersion, expectedTip, id: card.id, fields: { status: "doing" } } as const;
  const forged = { ...add, actor };
  const wrong = { ...edit, fields: { status: "doing", closed: {} } } as const;
  const requests: PairedCard[] = [
    forged, wrong, { ...add, expectedTip: "branch" }, { ...edit, cardVersion: "branch" },
    { ...edit, fields: {} }, { ...edit, id: "../c1" }, { ...add, source: { ...source, quote: " " } },
    { ...add, source: { ...source, quote: " " + source.quote } },
    { ...add, source: { ...source, quote: "x@example.com" } },
  ];
  for (const request of requests) {
    expect((await runPairedCard(input, request, async () => {
      calls.push("approve");
      return { ok: true, value: true };
    })).ok).toBeFalse();
  }
  expect(calls).toBeEmpty();
});
