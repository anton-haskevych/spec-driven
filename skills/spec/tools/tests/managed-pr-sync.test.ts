import { statusChange } from "../plan/pr-sync-send";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { writeManagedPrSync, type PrEvidence, type PrSyncDeps, type PrSyncRequest } from "../commands/managed-pr-sync";
import { gitAt } from "../core/git";
import { BASE_LAYOUT } from "../mainline/base-cache";
import { phaseDocPath, prDocPath, specDocPath } from "../plan/kinds";
import type { PrView } from "../pr/checks/types";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { sessionDocPath } from "../sessions/session-doc";
import { approvedPrSyncCases } from "./approved-pr-sync-cases";
import { fakeCheckout, type FakeCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { fetchMain } from "./pin-default";
import { check, prView } from "./pr-factories";
import { joinedDocs, phaseDoc, prDoc, sessionDoc } from "./record-factories";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { createTree, withSettings, type Tree } from "./tree";

const sha = "a".repeat(40);
const head = "b".repeat(40);
const spec = "checkout";
const branch = "feat/checkout-pr-a";
const request: PrSyncRequest = { action: "pr-sync", spec, group: "A", number: 875, headRefOid: head };
const path = prDocPath(spec, request.group);
const registration = sessionDocPath(claimant);
const initial = { ...prDoc(), extension: { preserve: true } };
const merged = { state: "MERGED", mergeCommit: "e".repeat(40), closedAt: "2026-12-01T12:00:00Z" };
let tree: Tree;
let dir: string;
let checkout: FakeCheckout;
let deps: PrSyncDeps;
let key: string;

function evidence(view: Partial<PrView> = {}, changes: Partial<PrEvidence> = {}): PrEvidence {
  return {
    originKey: key, headOriginKey: key, authorization: "allowed",
    view: prView({ headRefName: branch, headRefOid: head, checks: [check()], ...view }), ...changes,
  };
}

function session() {
  return sessionDoc({ ref: claimant, who: "spec-tests", host: hostname(), tree: basename(dir), spec, mode: "babysit" });
}

beforeEach(() => {
  tree = createTree("managed-pr-sync-");
  dir = realpathSync(tree.root);
  checkout = fakeCheckout({ commonDir: join(dir, ".git"), answers: [
    [["git", "remote", "get-url", "--all", "origin"], { stdout: "https://fixture.invalid/repo" }],
    [["git", "remote", "get-url", "--push", "--all", "origin"], { stdout: "https://fixture.invalid/repo" }],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
    [["git", "ls-remote", "--symref", "origin", "HEAD"], { stdout: "ref: refs/heads/main\tHEAD\n" + sha + "\tHEAD" }],
    ...fetchMain(sha),
    [["git", "rev-parse", "--show-prefix"], {}],
    [["git", "merge-base", "--is-ancestor", merged.mergeCommit, sha], { code: 1 }],
  ] });
  withSettings({ write: (name, text) => tree.write(".git/spec-board/base/" + sha + "." + BASE_LAYOUT + "/" + name, text) });
  const origin = claimOriginKey(gitAt(dir, checkout.runner));
  if (!origin.ok || !origin.value) throw Error("missing test origin");
  key = origin.value;
  seedRecord(checkout.record, {
    [META_PATH]: { layout: RECORD_LAYOUT },
    ...joinedDocs(spec, [phaseDoc({ pr: "A" })], { layout: RECORD_LAYOUT }),
    [path]: initial, [registration]: session(),
  });
  deps = {
    ...checkout, now: () => new Date("2026-12-11T12:00:00Z"), env: { CODEX_THREAD_ID: claimant.id },
    boardSession: { own: claimant, sources: [claimant.source, claudeSource], verifyLease: () => ({ ok: true, value: true }) },
    readPr: () => ({ ok: true, value: evidence() }),
  };
});

afterEach(() => {
  expect(listOutbox(outboxDir(join(dir, ".git")))).toHaveLength(0);
  tree.cleanup();
});

const sync = (input = request) => writeManagedPrSync(dir, input, deps);

test("the branch reader supplies the check verdict, preserving extensions and leaving the session alone", async () => {
  const { record } = checkout;
  const lookups: string[] = [];
  deps.readPr = (name) => (lookups.push(name), { ok: true, value: evidence() });
  const first = await sync();
  expect(first).toMatchObject({ ok: true, value: { kind: "landed", sha: record.tip, notes: [] } });
  expect(lookups).toEqual([branch, branch]);
  expect(docOf(record, path)).toEqual({ ...initial, state: "green", headRefOid: head, number: request.number });
  const tip = record.tip;
  expect(await sync()).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect(record.tip).toBe(tip);
  deps.readPr = () => ({ ok: true, value: evidence({ checks: [check({ bucket: "fail" })] }) });
  expect((await sync()).ok).toBeTrue();
  expect(docOf(record, path)).toHaveProperty("state", "open");
  expect(docOf(record, registration)).toEqual(session());
});

test("a moved head, another repository, a changed target or a hold cannot reach the push", async () => {
  const tip = checkout.record.tip;
  for (const changed of [
    evidence({ headRefOid: sha }), evidence({ headRefName: "other" }), evidence({ number: 876 }),
    evidence({ baseRefName: "other" }), evidence({}, { originKey: "other" }), evidence({}, { headOriginKey: "fork" }),
    evidence({}, { authorization: "denied" }), evidence({}, { authorization: "held" }),
    evidence({ state: "MERGED" }), evidence({ state: "UNKNOWN" }),
  ]) {
    let reads = 0;
    deps.readPr = () => ({ ok: true, value: ++reads === 1 ? evidence() : changed });
    expect((await sync()).ok).toBeFalse();
    expect(reads).toBe(2);
    expect(checkout.record.tip).toBe(tip);
  }
});

test("a disappearing PR and an offline board never queue", async () => {
  const { record } = checkout;
  const tip = record.tip;
  let reads = 0;
  deps.readPr = () => ++reads === 1 ? { ok: true, value: evidence() } : { ok: false, reason: "gone" };
  expect(await sync()).toEqual({ ok: false, reason: "gone" });
  record.offline = true;
  expect((await sync()).ok).toBeFalse();
  expect(reads).toBe(2);
  expect(record.tip).toBe(tip);
});

test("native identity and the generation must still match after the last read", async () => {
  const tip = checkout.record.tip;
  deps.env = { CLAUDE_CODE_SESSION_ID: claimant.id };
  expect((await sync()).ok).toBeFalse();
  expect(checkout.record.fetches).toBe(0);
  deps.env = { CODEX_THREAD_ID: claimant.id };
  let reads = 0;
  deps.readPr = () => (++reads, { ok: true, value: evidence() });
  deps.boardSession.verifyLease = () => reads === 2 ? { ok: false, reason: "generation changed" } : { ok: true, value: true };
  expect(await sync()).toEqual({ ok: false, reason: "generation changed" });
  expect(checkout.record.tip).toBe(tip);
});

test("different session, host, tree, user, spec or layout leaves the PR untouched", async () => {
  const { record } = checkout;
  for (const patch of [
    { host: "other" }, { who: "other" }, { tree: "other" }, { spec: "other" },
    { ref: { source: claudeSource, id: claimant.id } }, { lastWriteAt: "2026-12-12T03:00:00Z" },
  ]) {
    const tip = seedRecord(record, { [registration]: { ...session(), ...patch } });
    expect((await sync()).ok).toBeFalse();
    expect(record.tip).toBe(tip);
  }
  for (const layout of [1, RECORD_LAYOUT + 1]) {
    const tip = seedRecord(record, { [registration]: session(), [META_PATH]: { layout } });
    expect((await sync()).ok).toBeFalse();
    expect(record.tip).toBe(tip);
  }
});

test("a replaced observation on a competing push survives the retry", async () => {
  const { record } = checkout;
  const next = prDoc({ state: "open", number: request.number, headRefOid: sha });
  record.racerBeforeNextPush = () => seedRecord(record, { [path]: next });
  expect((await sync()).ok).toBeFalse();
  expect(docOf(record, path)).toEqual(next);
});

test("a competing session end cannot authorize retry or recreate the registration", async () => {
  const { record } = checkout;
  record.racerBeforeNextPush = () => record.landFromAnotherMachine([{ path: registration, text: undefined }]);
  expect((await sync()).ok).toBeFalse();
  expect(docOf(record, registration)).toBeUndefined();
  expect(docOf(record, path)).toEqual(initial);
});

test("a caller cannot supply a verdict or bypass the reader with a shortened head", async () => {
  const injected = { ...request, state: "green" };
  expect((await sync(injected)).ok).toBeFalse();
  expect((await sync({ ...request, headRefOid: head.slice(0, 7) })).ok).toBeFalse();
  expect(checkout.record.fetches).toBe(0);
  deps.readPr = () => { throw Error("unavailable"); };
  expect((await sync()).ok).toBeFalse();
  expect(docOf(checkout.record, path)).toEqual(initial);
});

test("newer numbers, ambiguous branches, incomplete plans and file-only specs are preserved", async () => {
  const { record } = checkout;
  for (const docs of [
    { [path]: prDoc({ state: "open", number: request.number + 1 }) },
    { [path]: initial, [prDocPath(spec, "B")]: prDoc({ group: "B", branch }) },
    { [prDocPath(spec, "B")]: prDoc({ group: "B" }), [phaseDocPath(spec, "1")]: {} },
  ]) {
    const tip = seedRecord(record, docs);
    expect((await sync()).ok).toBeFalse();
    expect(record.tip).toBe(tip);
  }
  const tip = record.landFromAnotherMachine([{ path: specDocPath(spec), text: undefined }]);
  expect((await sync()).ok).toBeFalse();
  expect(record.tip).toBe(tip);
});

test("a final merge before the cut stays stale, a current merge updates the lanes atomically", async () => {
  const { record } = checkout;
  const final = { ...request, group: "default" };
  const finalBranch = "feat/checkout";
  const finalPath = prDocPath(spec, final.group);
  const specBranch = { cutFrom: sha, cutAt: "2026-12-03T12:00:00Z", shipAlone: [] };
  const tip = seedRecord(record, {
    ...joinedDocs(spec, [phaseDoc({ pr: "A" })], { layout: RECORD_LAYOUT, specBranch }),
    [finalPath]: prDoc({ group: final.group, branch: finalBranch }),
  });
  deps.readPr = () => ({ ok: true, value: evidence({ ...merged, headRefName: finalBranch }) });
  expect((await sync(final)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  deps.readPr = () => ({ ok: true, value: evidence({ ...merged, headRefName: finalBranch, closedAt: "2026-12-10T12:00:00Z" }) });
  expect((await sync(final)).ok).toBeTrue();
  expect(docOf(record, finalPath)).toMatchObject({ state: "merged", mergedSha: merged.mergeCommit, headRefOid: head });
  expect(docOf(record, path)).toMatchObject({ ...initial, state: "merged", mergedSha: merged.mergeCommit });
  expect(docOf(record, specDocPath(spec))).not.toHaveProperty("specBranch");
});
approvedPrSyncCases(() => ({ dir, checkout, request, deps, evidence: evidence() }));

test("status approval binds only one exact edit while allowing extension key reordering", () => {
  const prior = { ...initial, number: 875, state: "draft", headRefOid: head };
  const text = JSON.stringify({ extension: prior.extension, ...prDoc(), number: 875, state: "open", headRefOid: head });
  const change = { path, text };
  expect(statusChange(request, prior, [change])).toEqual({ next: "open", expectedText: text });
  for (const patch of [{ number: 5 }, { state: "closed" }, { headRefOid: sha }, { extension: null }])
    expect(statusChange(request, prior, [{ path, text: JSON.stringify({ ...prior, ...patch }) }])).toBeUndefined();
  expect(statusChange(request, prior, [change, change])).toBeUndefined();
  expect(statusChange(request, prior, [{ ...change, path: specDocPath(spec) }])).toBeUndefined();
});
