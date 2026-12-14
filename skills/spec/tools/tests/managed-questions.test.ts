import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { join } from "node:path";
import { writeManagedQuestion, type ConfirmedAnswer, type QuestionDeps, type QuestionRequest } from "../commands/managed-questions";
import { withPark } from "../core/park";
import { phaseDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { blobVersion, serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, type FakeCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, sessionDoc, task } from "./record-factories";
import { claimant, otherCodexSource } from "./runtime-claim-factories";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

const actor = { ref: claimant, host: hostname() };
const by = "spec-tests";
const phase = phaseDoc({ tasks: [task({ gate: true, text: "Gate: approve design" })] });
const specPath = specDocPath("alpha");
const phasePath = phaseDocPath("alpha", "1");
const path = questionDocPath("alpha", "q1");
const docs = joinedDocs("alpha", [phase], { owner: by, layout: RECORD_LAYOUT });
const version = (doc: unknown) => blobVersion(serializeDoc(doc));
const pins = {
  generation: crypto.randomUUID(), spec: "alpha", phase: "1",
  specVersion: version(docs[specPath]), phaseVersion: version(phase),
};
const ask = { ...pins, action: "ask", question: "Design approved?", recommend: "yes" } as const;
const question = { ...questionDoc({ about: "alpha#1:1.1", kind: "gate" }), extra: { kept: true } };
const answer = { ...pins, action: "answer", id: "q1", questionVersion: version(question) } as const;
const approval: ConfirmedAnswer = { target: answer, actor, by, text: "Agreed, go", kind: "approval" };

let tree: Tree;
let checkout: FakeCheckout;
let held: boolean;
let deps: QuestionDeps;
beforeEach(() => {
  tree = createTree("managed-questions-");
  withSettings(tree);
  joinedFiles(tree, [phase]);
  checkout = fakeCheckout({ commonDir: join(tree.root, ".git") });
  held = true;
  deps = {
    ...checkout, env: { CODEX_THREAD_ID: claimant.id }, now: () => new Date("2026-12-11T12:00:00Z"),
    boardSession: {
      own: claimant, sources: [claimant.source, otherCodexSource],
      verifyLease: () => held ? { ok: true, value: true } : { ok: false, reason: "generation changed" },
    },
  };
  seedRecord(checkout.record, { [META_PATH]: { layout: RECORD_LAYOUT }, ...docs });
});
afterEach(() => tree.cleanup());

function run(request: QuestionRequest, confirmed?: ConfirmedAnswer) {
  if (!confirmed) return writeManagedQuestion(tree.root, request, deps);
  return writeManagedQuestion(tree.root, request, { ...deps, readConfirmedAnswer: async () => ({ ok: true, value: confirmed }) });
}

test("asking uses the real gate policy and stamps only the qualified actor alongside the question", async () => {
  const { record } = checkout;
  expect(await run(ask)).toMatchObject({ ok: true, value: { kind: "landed", sha: record.tip } });
  expect(docOf(record, path)).toMatchObject({
    kind: "gate", about: "alpha#1:1.1", askedBy: claimant.id, askedBySession: actor, recommend: "yes",
  });
  expect(docOf(record, sessionDocPath(claimant))).toMatchObject({ ...actor, who: by, spec: "alpha" });
  expect(docOf(record, phasePath)).toEqual(phase);
  const landed = record.tip;
  expect(await run({ ...ask, action: "park" })).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect((await run({ ...ask, question: "A second question?" })).ok).toBeFalse();
  expect(record.tip).toBe(landed);
});

test("a caller cannot supply a gate answer, reuse another confirmation or count a reply as approval", async () => {
  const { record } = checkout;
  const tip = seedRecord(record, { [path]: question });
  const forged = { ...answer, text: "yes", by, approved: true };
  expect((await run(forged, approval)).ok).toBeFalse();
  expect((await run(answer)).ok).toBeFalse();
  const wrong: Partial<ConfirmedAnswer>[] = [
    { kind: "reply" }, { by: "other" }, { text: " " }, { actor: { ...actor, host: "other" } },
    { actor: { ...actor, ref: { ...claimant, source: otherCodexSource } } },
    { target: { ...answer, generation: "other" } }, { target: { ...answer, id: "q2" } },
    { target: { ...answer, questionVersion: "earlier" } }, { target: { ...answer, phaseVersion: "earlier" } },
  ];
  for (const patch of wrong) expect((await run(answer, { ...approval, ...patch })).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  expect(await run(answer, approval)).toMatchObject({ ok: true, value: { kind: "landed", sha: record.tip } });
  expect(docOf(record, path)).toMatchObject({ ...question, answer: { actor, by, text: approval.text, approvedVersion: answer.questionVersion } });
  expect(docOf(record, phasePath)).toEqual(phase);
  expect((await run(answer, approval)).ok).toBeFalse();
});

test("only the assigned user can write, even with a fresh version and verified decision", async () => {
  const spec = { ...docs[specPath], owner: "different" };
  const tip = seedRecord(checkout.record, { [specPath]: spec, [path]: question });
  const specVersion = version(spec);
  const target = { ...answer, specVersion };
  expect((await run(target, { ...approval, target })).ok).toBeFalse();
  expect((await run({ ...ask, specVersion })).ok).toBeFalse();
  expect(checkout.record.tip).toBe(tip);
});

test("an unavailable reader or changed lease during confirmation holds the answer before fetching", async () => {
  const { record } = checkout;
  const tip = seedRecord(record, { [path]: question });
  deps.readConfirmedAnswer = async () => { throw Error("interrupted"); };
  expect((await run(answer)).ok).toBeFalse();
  deps.readConfirmedAnswer = async () => {
    held = false;
    return { ok: true, value: approval };
  };
  expect((await run(answer)).ok).toBeFalse();
  expect(record.fetches).toBe(0);
  expect(record.tip).toBe(tip);
});

test("a stale target, changed gate, competing question, malformed document or displaced registration holds the answer", async () => {
  const { record } = checkout;
  seedRecord(record, { [path]: question });
  const changed = phaseDoc();
  const target = { ...answer, phaseVersion: version(changed) };
  for (const old of [{ ...answer, phaseVersion: "old" }, { ...answer, specVersion: "old" }, { ...answer, questionVersion: "old" }]) {
    expect((await run(old, { ...approval, target: old })).ok).toBeFalse();
  }
  seedRecord(record, { [phasePath]: changed });
  expect((await run(target, { ...approval, target })).ok).toBeFalse();
  const stamp = sessionDocPath(claimant);
  const second = questionDocPath("alpha", "q2");
  seedRecord(record, { [phasePath]: phase, [stamp]: sessionDoc({ ...actor, who: by, host: "another" }) });
  expect((await run(answer, approval)).ok).toBeFalse();
  for (const other of [{}, { ...question, id: "q2" }]) {
    const tip = seedRecord(record, { [stamp]: sessionDoc({ ...actor, who: by }), [second]: other });
    expect((await run(answer, approval)).ok).toBeFalse();
    expect(record.tip).toBe(tip);
  }
});

test("no competing file park, unavailable board, old layout or pending change is overwritten", async () => {
  const { record } = checkout;
  const old = { ...docs[specPath], layout: RECORD_LAYOUT - 1 };
  seedRecord(record, { [specPath]: old });
  expect((await run({ ...ask, specVersion: version(old) })).ok).toBeFalse();
  for (const layout of [RECORD_LAYOUT - 1, RECORD_LAYOUT + 1]) {
    seedRecord(record, { ...docs, [META_PATH]: { layout } });
    expect((await run(ask)).ok).toBeFalse();
  }
  const tip = seedRecord(record, { [META_PATH]: { layout: RECORD_LAYOUT } });
  const file = "docs/specs/alpha/in-flight/phase-1.md";
  tree.write(file, withPark(undefined, "1", { parkedAt: "then", question: "Already?" }));
  expect((await run(ask)).ok).toBeFalse();
  tree.write(file, "");
  tree.write("docs/specs/_playbook/settings.md", "");
  expect((await run(ask)).ok).toBeFalse();
  withSettings(tree);
  tree.write(".git/spec-board/outbox/pending.json", "{}");
  expect((await run(ask)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
});

test("generation or native identity lost before push prevents a write", async () => {
  const { record } = checkout;
  const tip = record.tip;
  const commit = record.commit;
  record.commit = (...args) => {
    const result = commit(...args);
    held = false;
    return result;
  };
  expect((await run(ask)).ok).toBeFalse();
  expect(held).toBeFalse();
  held = true;
  deps.env = { CLAUDE_CODE_SESSION_ID: claimant.id };
  expect((await run(ask)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
});

test("a racing edit cannot redirect unpark to another version", async () => {
  const { record } = checkout;
  const target = { ...answer, action: "unpark" } as const;
  seedRecord(record, { [path]: question });
  const edited = { ...question, question: "Another design?" };
  record.racerBeforeNextPush = () => { seedRecord(record, { [path]: edited }); };
  expect((await run(target, { ...approval, target })).ok).toBeFalse();
  expect(docOf(record, path)).toEqual(edited);
});

test("offline and lost push receipts stay unconfirmed without replaying an approval", async () => {
  const { record } = checkout;
  seedRecord(record, { [path]: question });
  record.offline = true;
  expect((await run(answer, approval)).ok).toBeFalse();
  record.offline = false;
  const push = record.push;
  record.push = (...args) => {
    expect(push(...args).kind).toBe("pushed");
    return { kind: "offline", reason: "reply lost" };
  };
  expect(await run(answer, approval)).toMatchObject({ ok: false, reason: expect.stringContaining("unconfirmed") });
  expect(docOf(record, path)).toMatchObject({ answer: { actor, by } });
  expect(listOutbox(outboxDir(join(tree.root, ".git")))).toHaveLength(0);
});
