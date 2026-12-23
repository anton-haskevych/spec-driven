import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { join } from "node:path";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { gitAt } from "../core/git";
import { INTENT_PLANNERS, intentRunners } from "../plan/intents";
import { phaseDocPath, questionDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { flushOutbox, listOutbox, queueIntent, type Intent } from "../record/outbox";
import { visibleDocuments } from "../record/visible-documents";
import { legacyClaudeRef } from "../sessions/own";
import { docOf, fakeRecord, seedRecord, viewOf, viewOfTexts } from "./fake-record";
import { cardDoc, joinedDocs, phaseDoc, sourceDoc } from "./record-factories";
import { strictRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const actor = { ref: legacyClaudeRef("s1"), host: hostname() };
const session = actor.ref.id;
const now = new Date("2026-12-11T12:00:00Z");
const spec = "alpha";
const phase = "1";
const at = "2026-12-11T12:00:00Z";
const docs = { ...joinedDocs(spec, [phaseDoc()], { layout: 4 }), [cardDocPath("c96")]: cardDoc() };
const options = { validate: validateRecordDoc, pause: async () => {} };
const ask = { spec, phase, question: "Ship?", by: session, at };
const set = { spec, phase, fields: { title: "Edit" } };
const owner = { spec, key: "owner", value: "Alex" };
const source = sourceDoc({ role: "mention", quote: "  verbatim text  " });
const card = { action: "update", id: "c96", fields: { title: "Changed" } };
let tree: Tree;
beforeEach(() => { tree = createTree("spec-record-queue-"); });
afterEach(() => tree.cleanup());

function local(command: string, args: unknown): Intent {
  return { command, args, actor, session };
}

for (const entry of [
  local("tick", { spec, phase, task: "1.1", evidence: "not a commit", at, tree: "tree", actor, session, unpushed: true }),
  local("field", { ...owner, actor: { ...actor, host: "someone-else" } }),
  local("field", { ...owner, ifVersion: "stale" }),
  local("set", { ...set, fields: { ...set.fields, future: "ignored" } }),
  local("ask", { ...ask, session: "s2" }),
  local("card", { ...card, ifVersion: 42 }),
  local("card", { ...card, fields: { ...card.fields, future: true } }),
  local("card", { action: "source", source: { ...source, actor: { ...actor, host: "other" } } }),
  { ...local("ask", ask), actor: { ...actor, schemaVersion: 99 } },
]) {
  test(`no partial projection or replay of ${entry.command} with unknown or conflicting fields: ${JSON.stringify(entry.args)}`, async () => {
    const record = fakeRecord();
    const tip = seedRecord(record, docs);
    const dir = join(tree.root, "queue");
    queueIntent(dir, entry, now);
    const view = viewOf(docs);
    expect(visibleDocuments(view, listOutbox(dir), INTENT_PLANNERS, { validate: validateRecordDoc })).toBe(view);
    const runners = intentRunners(gitAt(tree.root, strictRunner([])));
    expect(await flushOutbox(record, dir, runners, options)).toMatchObject({ sent: 0, pending: 1 });
    expect(record.tip).toBe(tip);
    expect(listOutbox(dir)[0]?.refused).toBeUndefined();
  });
}

test("a pending edit preserves untouched versions, including noncanonical JSON", () => {
  const path = cardDocPath("c96");
  const view = viewOfTexts(new Map(Object.entries(docs).map(([name, doc]) => [name, JSON.stringify(doc)])), { kind: "at", sha: "t" });
  const edited = visibleDocuments(view, [local("set", set)], INTENT_PLANNERS, { validate: validateRecordDoc });
  expect(edited.version(path)).toBe(view.version(path));
  expect(edited.doc(phaseDocPath(spec, phase))).toMatchObject({ title: "Edit" });
});

test("plan, questions, notes, source and fields replay exactly as shown offline, preserving the speaker and author", async () => {
  const record = fakeRecord();
  seedRecord(record, docs);
  const dir = join(tree.root, "queue");
  for (const entry of [
    local("set", set), local("ask", ask), local("answer", { spec, id: "q1", text: "Yes", by: "Alex", at }),
    local("card", { action: "source", source }), local("note", { spec, phase, note: "A handoff", by: session, at }),
    local("field", owner), local("field", { spec, key: "focus", value: "must", focus: "add" }),
    local("field", { spec, key: "ship", value: "hold-for-review" }),
  ]) queueIntent(dir, entry, now);
  const overlay = visibleDocuments(viewOf(docs), listOutbox(dir), INTENT_PLANNERS, { validate: validateRecordDoc });
  const runners = intentRunners(gitAt(tree.root, strictRunner([])));
  expect(await flushOutbox(record, dir, runners, options)).toMatchObject({ sent: 8, pending: 0 });
  for (const path of overlay.paths()) expect(docOf(record, path)).toEqual(overlay.doc(path));
  expect(overlay.doc(specDocPath(spec))).toMatchObject({ owner: "Alex", focus: "must", ship: "hold-for-review", planVersion: 2 });
  expect(overlay.doc(phaseDocPath(spec, phase))).toMatchObject({ title: "Edit", handoff: { by: session } });
  expect(overlay.doc(questionDocPath(spec, "q1"))).toMatchObject({ askedBy: session, answer: { by: "Alex" } });
  expect(overlay.doc(sourceDocPath("c96", "a"))).toEqual(source);
});
