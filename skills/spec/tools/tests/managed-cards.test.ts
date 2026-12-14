import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { MANAGED_SOURCE } from "../cards/intents";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { cardCommand } from "../commands/card";
import { writeManagedCards } from "../commands/managed-cards";
import { gitAt } from "../core/git";
import { BASE_LAYOUT } from "../mainline/base-cache";
import { intentRunners, managedCardRunners } from "../plan/intents";
import { validateRecordDoc } from "../plan/kinds";
import { readPlansAt } from "../plan/read-plans";
import { blobVersion, serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { flushOutbox, listOutbox, outboxDir } from "../record/outbox";
import { ideaEdit } from "../runtime/codex/planning-entry-local";
import type { BoardSession } from "../sessions/board-writer";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { fetchMain } from "./pin-default";
import { cardDoc, sourceDoc } from "./record-factories";
import { claimant, otherCodexSource } from "./runtime-claim-factories";
import { createTree, withSettings, type Tree } from "./tree";

const generation = crypto.randomUUID();
const actor = { ref: claimant, host: hostname() };
const claude = legacyClaudeRef(claimant.id);
const sources = [claimant.source, claude.source, otherCodexSource];
const card = cardDoc();
const path = cardDocPath(card.id);
const origin = sourceDocPath(card.id, "a");
const mention = sourceDocPath(card.id, "b");
const source = sourceDoc({ role: "mention", quote: "Keep these events", ref: "thread 7" });
const cardVersion = blobVersion(serializeDoc(card));
const request = { action: "card-source", generation, source, cardVersion } as const;
const file = "docs/specs/_backlog/events.md";
const text = "---\ntitle: Events\ntags: [schedule]\n---\nKeep all events.\n";
const fromFile = { action: "card-import", generation, slug: "events", backlogVersion: blobVersion(text) } as const;
const now = () => new Date("2026-12-11T12:00:00Z");
let tree: Tree;

beforeEach(() => { tree = createTree("managed-cards-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const dir = realpathSync(tree.root);
  const commonDir = join(dir, ".git");
  const queue = outboxDir(commonDir);
  const sha = "a".repeat(40);
  const checkout = fakeCheckout({ commonDir, answers: [
    ...fetchMain(sha),
    [["git", "rev-parse", "--show-prefix"], {}],
  ] });
  withSettings(tree);
  withSettings({ write: (name, value) => tree.write(".git/spec-board/base/" + sha + "." + BASE_LAYOUT + "/" + name, value) });
  const { record } = checkout;
  seedRecord(record, { [path]: card, [origin]: sourceDoc() });
  record.fetchTip();
  const boardSession: BoardSession = { own: claimant, sources, verifyLease: () => ({ ok: true, value: true }) };
  const deps = { ...checkout, boardSession, env: { CODEX_THREAD_ID: claimant.id }, now };
  const git = gitAt(dir, checkout.runner);
  const drain = (id: string = generation) => flushOutbox(record, queue, managedCardRunners(git, id, dir), {
    boardSession: { ...boardSession, own: claude }, validate: validateRecordDoc,
  });
  const pending = () => listOutbox(queue, sources);
  return { dir, deps, git, queue, record, drain, pending };
}

test("a source retry must match the original actor, machine and entire immutable quote", async () => {
  const { dir, deps, record } = fixture();
  expect(await writeManagedCards(dir, request, deps)).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(docOf(record, mention)).toEqual({ ...source, actor });
  expect(docOf(record, sessionDocPath(claimant))).toMatchObject(actor);
  const tip = record.tip;
  expect(await writeManagedCards(dir, request, deps)).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  for (const change of [{ person: "Someone else" }, { app: "different" }, { ref: "elsewhere" }, { occurredAt: "2026-12-10" }]) {
    expect((await writeManagedCards(dir, { ...request, source: { ...source, ...change } }, deps)).ok).toBeFalse();
  }
  expect(record.tip).toBe(tip);
  for (const ref of [claude, { ...claimant, source: otherCodexSource }, claimant]) {
    const other = { ref, host: ref === claimant ? "elsewhere" : actor.host };
    const before = seedRecord(record, { [mention]: { ...source, actor: other } });
    expect((await writeManagedCards(dir, request, deps)).ok).toBeFalse();
    expect(record.tip).toBe(before);
  }
});

test("invalid input, a second origin and an incompatible layout never queue", async () => {
  const { dir, deps, record, pending } = fixture();
  record.offline = true;
  const spoof = { ...request, actor };
  for (const change of [spoof, { ...request, cardVersion: "a".repeat(40) },
    ...[{ actor }, { quote: "person@example.com" }, { role: "origin" as const }, { quote: "" }]
      .map((fields) => ({ ...request, source: { ...source, ...fields } }))]) {
    expect((await writeManagedCards(dir, change, deps)).ok).toBeFalse();
  }
  record.offline = false;
  const tip = seedRecord(record, { [META_PATH]: { layout: RECORD_LAYOUT + 1 } });
  expect((await writeManagedCards(dir, request, deps)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  expect(pending()).toEqual([]);
});

test("only a verified replay in the same generation can send an offline source", async () => {
  const { dir, deps, git, queue, record, drain, pending } = fixture();
  record.offline = true;
  expect(await writeManagedCards(dir, request, deps)).toMatchObject({ ok: true, value: { kind: "queued", pending: 1 } });
  const entry = pending()[0];
  expect(entry).toMatchObject({ actor, command: MANAGED_SOURCE, args: { source, cardVersion, generation, actor } });
  const overlay = readPlansAt(dir, deps, now()).record;
  expect(overlay.kind === "read" && overlay.view.doc(mention)).toEqual({ ...source, actor });
  record.offline = false;
  expect(await flushOutbox(record, queue, intentRunners(git), { validate: validateRecordDoc })).toMatchObject({ sent: 0, pending: 1 });
  expect(await drain(crypto.randomUUID())).toMatchObject({ sent: 0, pending: 1 });
  tree.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: off\n---\n");
  expect(await drain()).toMatchObject({ sent: 0, pending: 1 });
  withSettings(tree);
  tree.write(".git/spec-board/outbox/1.json", JSON.stringify({ ...entry, actor: { ...actor, ref: claude } }));
  expect(await drain()).toMatchObject({ sent: 0, pending: 1 });
  expect(pending()[0]?.blocked).toContain("owner");
  expect(docOf(record, mention)).toBeUndefined();
  tree.write(".git/spec-board/outbox/1.json", JSON.stringify(entry));
  expect(await drain()).toMatchObject({ sent: 1, pending: 0 });
  expect(docOf(record, mention)).toEqual({ ...source, actor });
  expect(docOf(record, sessionDocPath(claude))).toBeUndefined();
});

test("conflicting replay stays pending, including a legacy quote with missing attribution", async () => {
  const { dir, deps, record, drain, pending } = fixture();
  record.offline = true;
  await writeManagedCards(dir, request, deps);
  record.offline = false;
  const tip = seedRecord(record, { [mention]: source });
  expect(await drain()).toMatchObject({ sent: 0, pending: 1 });
  expect(pending()[0]?.refused).toContain("conflicting source");
  expect(record.tip).toBe(tip);
});

test("a racing card edit wins, a racing distinct source gets its own letter", async () => {
  const { dir, deps, record } = fixture();
  record.racerBeforeNextPush = () => seedRecord(record, { [path]: { ...card, title: "Changed" } });
  expect((await writeManagedCards(dir, request, deps)).ok).toBeFalse();
  expect(docOf(record, mention)).toBeUndefined();
  seedRecord(record, { [path]: card });
  const other = { ...source, quote: "Earlier", extension: true };
  record.racerBeforeNextPush = () => seedRecord(record, { [mention]: other });
  expect((await writeManagedCards(dir, request, deps)).ok).toBeTrue();
  expect(docOf(record, mention)).toEqual(other);
  expect(docOf(record, sourceDocPath(card.id, "c"))).toEqual({ ...source, actor });
});

test("an import is never queued or allowed to race a changed file", async () => {
  const { dir, deps, record, pending } = fixture();
  tree.write(file, text);
  record.offline = true;
  expect((await writeManagedCards(dir, fromFile, deps)).ok).toBeFalse();
  record.offline = false;
  const fetch = record.fetchTip;
  record.fetchTip = () => { tree.write(file, text + "Other"); return fetch(); };
  const before = record.tip;
  expect((await writeManagedCards(dir, fromFile, deps)).ok).toBeFalse();
  expect(record.tip).toBe(before);
  expect(pending()).toEqual([]);
});

test("missing, symlinked or changed files, unknown covers and unreadable records cannot start an import", async () => {
  const { dir, deps, record } = fixture();
  const before = record.tip;
  expect((await writeManagedCards(dir, fromFile, deps)).ok).toBeFalse();
  const local = tree.write(file, text);
  symlinkSync(local, join(dir, "docs/specs/_backlog/link.md"));
  for (const change of [{ slug: "link" }, { slug: "../events" }, { backlogVersion: "a".repeat(40) }, { covers: ["absent"] }]) {
    expect((await writeManagedCards(dir, { ...fromFile, ...change }, deps)).ok).toBeFalse();
  }
  expect(record.tip).toBe(before);
  const broken = seedRecord(record, { [origin]: { ref: file } });
  expect((await writeManagedCards(dir, fromFile, deps)).ok).toBeFalse();
  expect(record.tip).toBe(broken);
});

test.each(["managed", "command"])("%s import keeps the exact idea origin on readback and refuses duplicates", async route => {
  const { dir, deps, record, pending } = fixture();
  const words = "  Keep both  discounts.\r\n\tShow zero  \n";
  const item = ideaEdit({ cwd: dir, spec: fromFile.slug }, words, "Events");
  if (!item) throw Error("Expected a new backlog file");
  tree.write(item.path, item.text);
  const request = { ...fromFile, backlogVersion: blobVersion(item.text) };
  if (route === "managed") {
    expect(await writeManagedCards(dir, request, deps)).toMatchObject({ ok: true, value: { kind: "landed" } });
  } else {
    expect(await cardCommand(dir, ["import", request.slug], deps)).toContain("added");
  }
  const tip = record.tip;
  const result = JSON.parse(await cardCommand(dir, ["list", "--json"], deps));
  expect(result.cards).toHaveLength(2);
  expect(result.cards).toContainEqual(expect.objectContaining({
    origin: expect.objectContaining({ app: "backlog", ref: file, quote: words }),
  }));
  expect((await writeManagedCards(dir, request, deps)).ok).toBeFalse();
  expect(await cardCommand(dir, ["import", request.slug], deps)).toContain("already card");
  expect(record.tip).toBe(tip);
  expect(pending()).toEqual([]);
});

test("a padded mention only permits a byte-identical retry from its original actor", async () => {
  const { dir, deps, record, pending } = fixture();
  const padded = { ...source, quote: "  " + source.quote + "\n" };
  const retry = { ...request, source: padded };
  const first = seedRecord(record, { [mention]: { ...padded, actor } });
  expect(await writeManagedCards(dir, retry, deps)).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect((await writeManagedCards(dir, request, deps)).ok).toBeFalse();
  expect(record.tip).toBe(first);
  const other = seedRecord(record, { [mention]: { ...padded, actor: { ...actor, host: "elsewhere" } } });
  for (const attempt of [retry, request]) expect((await writeManagedCards(dir, attempt, deps)).ok).toBeFalse();
  expect(record.tip).toBe(other);
  expect(pending()).toEqual([]);
});
