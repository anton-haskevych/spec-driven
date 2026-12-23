import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { gitAt } from "../core/git";
import { INTENT_PLANNERS, intentRunners } from "../plan/intents";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { dropEntry, flushOutbox, listOutbox, queueIntent, sendIntent } from "../record/outbox";
import { hasLanded } from "../record/replay";
import { visibleDocuments, type UnsentChange } from "../record/visible-documents";
import { viewOfTexts } from "../record/view";
import type { BoardSession } from "../sessions/board-writer";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { docOf, fakeRecord, seedRecord, type FakeRecord } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { strictRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const actor = { ref: claimant, host: hostname() };
const session = claimant.id;
const own = legacyClaudeRef(session);
const sources = [claimant.source, own.source];
const now = new Date("2026-12-11T12:00:00Z");
const spec = "alpha";
const phase = "1";
const path = phaseDocPath(spec, phase);
const add = { session, actor, command: "task", args: { spec, phase, action: "add", texts: ["Offline task"] } };
const tick = { spec, phase, task: "1.1", at: now.toISOString(), tree: "a", session, actor, evidence: "Original work" };
const completed = task({ done: true, doneBy: session, doneBySession: actor, doneIn: tick.tree, doneAt: tick.at, evidence: tick.evidence });
const docs = joinedDocs(spec, [phaseDoc()]);
let tree: Tree;
let record: FakeRecord;
let current: boolean;
const boardSession: BoardSession = {
  own, sources,
  verifyLease: () => current ? { ok: true, value: true } : { ok: false, reason: "generation changed" },
};
const options = { boardSession, validate: validateRecordDoc, pause: async () => {} };
const runners = () => intentRunners(gitAt(tree.root, strictRunner([])));
const flush = () => flushOutbox(record, tree.root, runners(), options);
const pending = () => listOutbox(tree.root, sources);
const send = () => sendIntent(record, tree.root, add, runners(), { ...options, boardSession: { ...boardSession, own: claimant } }, now);

beforeEach(() => {
  tree = createTree("managed-replay-");
  current = true;
  record = fakeRecord();
  record.includesAttempt = (tip, sha, trailer) => {
    if (!record.commits.get(sha)?.message.endsWith("\n\n" + trailer)) return { ok: false, reason: "wrong intent" };
    return { ok: true, value: tip === sha };
  };
  seedRecord(record, docs);
});
afterEach(() => tree.cleanup());

function loseResponse() {
  const push = record.push;
  record.push = (sha, lease) => {
    expect(push(sha, lease)).toEqual({ kind: "pushed" });
    record.push = push;
    return { kind: "offline", reason: "response lost" };
  };
}

test.each(["first send", "drain"])("lost response during %s cannot append the task a second time", async (step) => {
  loseResponse();
  if (step === "first send") {
    expect(await send()).toMatchObject({ kind: "queued" });
  } else {
    queueIntent(tree.root, add, now);
    expect(await flush()).toMatchObject({ kind: "offline", pending: 1 });
  }
  const tip = record.tip;
  expect(docOf(record, path)).toMatchObject({ tasks: [task(), task({ id: "1.2", text: "Offline task" })] });
  expect(pending()[0]?.actor).toEqual(actor);
  const view = viewOfTexts(record.filesAt(tip), tip ? { kind: "at", sha: tip } : { kind: "absent" });
  const landed = (change: UnsentChange) => hasLanded(record, view.tip, change);
  expect(visibleDocuments(view, pending(), INTENT_PLANNERS, { validate: validateRecordDoc, sources, landed })).toBe(view);
  expect(await flush()).toMatchObject({ sent: 1, pending: 0 });
  expect(record.tip).toBe(tip);
  expect(docOf(record, sessionDocPath(own))).toBeUndefined();
});

test("a push that got no answer shows its change once, whether it arrived or not", async () => {
  const shown = () => {
    const confirmed = viewOfTexts(record.filesAt(record.tip), { kind: "at", sha: record.tip! });
    return visibleDocuments(confirmed, pending(), INTENT_PLANNERS, { validate: validateRecordDoc, sources, landed: (change) => hasLanded(record, confirmed.tip, change) }).doc(path);
  };
  const push = record.push;
  record.push = () => ({ kind: "offline", reason: "no answer" });
  expect(await send()).toMatchObject({ kind: "queued" });
  record.push = push;
  expect(pending()[0]?.attempt).toBeDefined();
  const withTask = { tasks: [task(), { text: "Offline task" }] };
  expect(docOf(record, path)).toMatchObject({ tasks: [task()] });
  expect(shown()).toMatchObject(withTask);
  loseResponse();
  expect(await flush()).toMatchObject({ kind: "offline" });
  expect(docOf(record, path)).toMatchObject(withTask);
  expect(shown()).toMatchObject(withTask);
  // Nobody can tell whether it arrived: it shows.
  record.includesAttempt = () => ({ ok: false, reason: "shallow" });
  expect(pending()).toHaveLength(1);
  expect(shown()).toMatchObject({ tasks: expect.arrayContaining([expect.objectContaining({ text: "Offline task" })]) });
});

test.each(["actor", "arguments", "commit", "branch"])("interrupted evidence cannot authorize a changed %s", async (field) => {
  const original = record.tip;
  queueIntent(tree.root, add, now);
  loseResponse();
  expect(await flush()).toMatchObject({ kind: "offline" });
  const tip = record.tip;
  const entry = pending()[0];
  if (!entry?.attempt || !original) throw Error("missing interrupted push");
  const changes = {
    actor: { actor: { ...actor, ref: own } },
    arguments: { args: { ...add.args, texts: ["Changed"] } },
    commit: { attempt: { ...entry.attempt, commit: original } },
    branch: { command: "tick", args: { ...tick, unpushed: true, evidence: "a".repeat(40) + " on origin/feat/other" } },
  };
  const changed = { ...entry, ...changes[field] };
  tree.write("1.json", JSON.stringify(changed));
  expect(await flush()).toMatchObject({ sent: 0, pending: 1 });
  expect(pending()).toEqual([changed]);
  expect(record.tip).toBe(tip);
});

test("a lost response without an accepted push retries against the next fresh tip", async () => {
  const push = record.push;
  record.push = () => ({ kind: "offline", reason: "unreachable" });
  queueIntent(tree.root, add, now);
  expect(await flush()).toMatchObject({ kind: "offline" });
  record.push = push;
  seedRecord(record, { "elsewhere.json": { keep: true } });
  expect(await flush()).toMatchObject({ sent: 1, pending: 0 });
  expect(docOf(record, path)).toMatchObject({ tasks: [task(), task({ id: "1.2", text: "Offline task" })] });
  expect(docOf(record, "elsewhere.json")).toEqual({ keep: true });
});

test("an interrupted retry cannot forget a delayed first push", async () => {
  const push = record.push;
  record.push = () => ({ kind: "offline", reason: "timeout" });
  expect(await send()).toMatchObject({ kind: "queued", pending: 1 });
  const first = pending()[0]?.attempt;
  if (!first) throw Error("missing first attempt");
  record.push = (sha, lease) => {
    expect(push(first.commit, lease)).toEqual({ kind: "pushed" });
    expect(push(sha, lease)).toEqual({ kind: "refused" });
    return { kind: "offline", reason: "lost refusal" };
  };
  expect(await flush()).toMatchObject({ kind: "offline", pending: 1 });
  record.push = push;
  const [entry] = pending();
  if (!entry?.attempt) throw Error("missing retry attempt");
  const { nonce, commit } = entry.attempt;
  tree.write("1.json", JSON.stringify({ ...entry, attempt: { nonce, commit } }));
  expect(await flush()).toMatchObject({ sent: 0, pending: 1 });
  expect(record.tip).toBe(first.commit);
  tree.write("1.json", JSON.stringify(entry));
  expect(await flush()).toMatchObject({ sent: 1, pending: 0 });
  expect(record.tip).toBe(first.commit);
});

test.each(["pushed", "offline"] as const)("a replacement survives the first push response (%s)", async (kind) => {
  const push = record.push;
  record.push = (sha, lease) => {
    expect(pending()[0]?.attempt?.commit).toBe(sha);
    expect(push(sha, lease)).toEqual({ kind: "pushed" });
    expect(dropEntry(tree.root, 1)).toBeTrue();
    queueIntent(tree.root, { ...add, actor: { ...actor, ref: own } }, now);
    return kind === "offline" ? { kind, reason: "lost" } : { kind };
  };
  expect(await send()).toMatchObject({ kind: "failed" });
  expect(pending()).toMatchObject([{ n: 1, actor: { ref: own } }]);
});

test("losing generation after a successful first push requires a fresh writer to acknowledge it", async () => {
  record.racerBeforeNextPush = () => { current = false; };
  expect(await send()).toMatchObject({ kind: "failed" });
  const tip = record.tip;
  expect(pending()[0]?.attempt?.commit).toBe(tip);
  current = true;
  expect(await flush()).toMatchObject({ sent: 1, pending: 0 });
  expect(record.tip).toBe(tip);
});

test("a matching completed tick is reconciled across hosts without stamping the drainer", async () => {
  queueIntent(tree.root, { session, actor, command: "tick", args: tick }, now);
  expect(await flush()).toMatchObject({ sent: 1, pending: 0 });
  expect(docOf(record, path)).toMatchObject({ tasks: [completed] });
  const tip = record.tip;
  queueIntent(tree.root, { session, actor, command: "tick", args: tick }, now);
  expect(await flush()).toMatchObject({ sent: 1, pending: 0 });
  expect(record.tip).toBe(tip);
  expect(docOf(record, sessionDocPath(own))).toBeUndefined();
});

test("a replacement during fetch cannot send the old actor's change", async () => {
  const tip = record.tip;
  queueIntent(tree.root, add, now);
  const fetch = record.fetchTip;
  record.fetchTip = () => {
    expect(dropEntry(tree.root, 1)).toBeTrue();
    queueIntent(tree.root, { ...add, actor: { ...actor, ref: own } }, now);
    return fetch();
  };
  expect(await flush()).toMatchObject({ sent: 0, pending: 1 });
  expect(record.tip).toBe(tip);
  expect(pending()[0]?.actor?.ref).toEqual(own);
});

test("a sender cannot substitute the author while an earlier entry drains", async () => {
  queueIntent(tree.root, { session, actor, command: "tick", args: tick }, now);
  const next = structuredClone(add);
  record.racerBeforeNextPush = () => { next.actor.ref = own; };
  const sender = { ...options, boardSession: { ...boardSession, own: claimant } };
  expect(await sendIntent(record, tree.root, next, runners(), sender, now)).toMatchObject({ kind: "refused" });
  expect(pending()).toEqual([]);
  expect(docOf(record, path)).toMatchObject({ tasks: [completed] });
});

test.each(["landed", "unchanged", "refused"])("losing generation during %s leaves reconciliation pending", async (outcome) => {
  queueIntent(tree.root, { session, actor, command: "tick", args: tick }, now);
  if (outcome === "landed") record.racerBeforeNextPush = () => { current = false; };
  else {
    const doneBySession = outcome === "unchanged" ? actor : { ...actor, ref: own };
    seedRecord(record, { [path]: phaseDoc({ tasks: [{ ...completed, doneBySession }] }) });
    const fetch = record.fetchTip;
    record.fetchTip = () => { current = false; return fetch(); };
  }
  expect(await flush()).toMatchObject({ sent: 0, refused: [], pending: 1 });
  expect(pending()[0]?.refused).toBeUndefined();
});

test("an equal actor cannot acknowledge a queued completion with different evidence", async () => {
  const tip = seedRecord(record, { [path]: phaseDoc({ tasks: [{ ...completed, evidence: "Other work" }] }) });
  queueIntent(tree.root, { session, actor, command: "tick", args: tick }, now);
  expect(await flush()).toMatchObject({ sent: 0, pending: 1, refused: [{ actor }] });
  expect(record.tip).toBe(tip);
});

test("a conflicting field retry remains pending for the original actor", async () => {
  const args = { spec, key: "owner", value: "Alex", expected: null };
  queueIntent(tree.root, { session, actor, command: "field", args }, now);
  const other = { ...docs[specDocPath(spec)], owner: "Chris" };
  record.racerBeforeNextPush = () => { seedRecord(record, { [specDocPath(spec)]: other }); };
  expect(await flush()).toMatchObject({ sent: 0, pending: 1, refused: [{ actor }] });
  expect(docOf(record, specDocPath(spec))).toEqual(other);
});
