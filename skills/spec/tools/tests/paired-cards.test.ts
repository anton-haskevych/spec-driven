import { expect, test } from "bun:test";
import { hostname } from "node:os";
import { managedSourcePlan, readManagedSource } from "../cards/intents";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { LOCAL_CODEX } from "../runtime/sessions";
import { blobVersion, serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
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

