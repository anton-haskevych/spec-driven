import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { managedBoard, type ManagedBoardDeps } from "../commands/managed-board";
import { gitAt } from "../core/git";
import { BASE_LAYOUT } from "../mainline/base-cache";
import { specDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { RECORD_COPY_SUFFIX } from "../record/mirror";
import { listOutbox, outboxDir } from "../record/outbox";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { withWorkspaceLease } from "../workspaces/coordination";
import { fakeCheckout, type FakeCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { fetchMain } from "./pin-default";
import { joinedDocs, phaseDoc, sessionDoc } from "./record-factories";
import { claimant, runtimeSession } from "./runtime-claim-factories";
import { createTree, withSettings, type Tree } from "./tree";

const claude = legacyClaudeRef(claimant.id);
const generation = crypto.randomUUID();
const now = () => new Date("2026-12-11T12:00:00Z");
const root = realpathSync(join(import.meta.dir, "../../../.."));
const candidate = { root, version: "test", revision: "sha256:" + "a".repeat(64) };
const floor = ".git/spec-board/writer-floor.json";
const register = { action: "register", generation, mode: "review", spec: "alpha", title: "Verify" } as const;
const field = { action: "field", generation, intent: { key: "ship", value: "hold-for-review", spec: "alpha" } } as const;
const end = { action: "end", generation } as const;
const spec = specDocPath("alpha");
const path = sessionDocPath(claimant);
const host = hostname();
const session = sessionDoc({ ref: claimant, host, who: "spec-tests" });

let tree: Tree;
let dir: string;
let checkout: FakeCheckout;
let queue: string;
beforeEach(() => {
  tree = createTree("managed-board-");
  dir = realpathSync(tree.root);
  const commonDir = join(dir, ".git");
  queue = outboxDir(commonDir);
  const sha = "a".repeat(40);
  checkout = fakeCheckout({ commonDir, answers: [
    [["git", "remote", "get-url", "--all", "origin"], { stdout: "https://fixture.invalid/repo" }],
    [["git", "remote", "get-url", "--push", "--all", "origin"], { stdout: "https://fixture.invalid/repo" }],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
      { stdout: "worktree " + dir + "\0HEAD " + sha + "\0branch refs/heads/main\0\0" }],
    ...fetchMain(sha),
    [["git", "rev-parse", "--show-prefix"], {}],
  ] });
  withSettings(tree);
  withSettings({ write: (name, text) => tree.write(".git/spec-board/base/" + sha + "." + BASE_LAYOUT + "/" + name, text) });
  seedRecord(checkout.record, joinedDocs("alpha", [phaseDoc()], { layout: RECORD_LAYOUT }));
});
afterEach(() => tree.cleanup());

function fixture(own: SessionRef = claimant): ManagedBoardDeps {
  const installations = [claude, claimant].map(({ source }) => ({
    source, candidate: { ...candidate, root: source.runtime === own.source.runtime ? root : "/other-package" },
  }));
  const origin = claimOriginKey(gitAt(dir, checkout.runner));
  if (!origin.ok) throw Error(origin.reason);
  tree.write(floor, JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value }));
  const snapshot: SessionSnapshot = {
    coverage: installations.map(({ source }) => ({ state: "complete", source })),
    sessions: [claimant, claude].map((ref) => runtimeSession(ref, { cwd: dir })),
  };
  return {
    ...checkout, installations, own, now,
    inspectCandidate: (root) => ({ ok: true, value: { ...candidate, root } }),
    refreshSessions: async () => ({ ok: true, value: snapshot }),
    ...(own.source.runtime === "claude"
      ? { env: { CLAUDE_CODE_SESSION_ID: own.id }, readClaudeInitiator: () => ({ ok: true, value: { binding: own } }) }
      : { env: { CODEX_THREAD_ID: own.id } }),
  };
}

test("a lease alone cannot authorize removal, even for the exact session", async () => {
  const deps = fixture();
  const tip = seedRecord(checkout.record, { [path]: session });
  for (const stale of ["", crypto.randomUUID()]) expect((await managedBoard(dir, { ...end, generation: stale }, deps)).ok).toBeFalse();
  await withWorkspaceLease(dir, deps.runner, async (held) => {
    expect((await managedBoard(dir, end, deps)).ok).toBeFalse();
    return held();
  });
  rmSync(join(dir, floor));
  expect((await managedBoard(dir, end, deps)).ok).toBeFalse();
  expect(checkout.record.tip).toBe(tip);
  expect(checkout.record.fetches).toBe(0);
});

test("admission rechecks the native session, coverage, initiating process and package under the lease", async () => {
  const deps = fixture();
  const missing: SessionSnapshot = { coverage: [], sessions: [] };
  const peer = fixture(claude);
  expect((await managedBoard(dir, register, { ...peer, readClaudeInitiator: undefined })).ok).toBeFalse();
  expect((await managedBoard(dir, register, { ...peer, readClaudeInitiator: () => ({ ok: true, value: { binding: claimant } }) })).ok).toBeFalse();
  fixture();
  expect((await managedBoard(dir, register, { ...deps, env: { CODEX_THREAD_ID: "different" } })).ok).toBeFalse();
  expect((await managedBoard(dir, register, { ...deps, refreshSessions: async () => ({ ok: true, value: missing }) })).ok).toBeFalse();
  const stale = { ...deps, async refreshSessions() {
    tree.write(floor, "{}");
    return deps.refreshSessions();
  } };
  expect((await managedBoard(dir, register, stale)).ok).toBeFalse();
  expect(checkout.record.fetches).toBe(0);
});

test("equal native IDs register, stamp joined changes and end independently", async () => {
  const record = checkout.record;
  const first = await managedBoard(dir, register, fixture(claude));
  expect(first).toMatchObject({ ok: true, value: { kind: "registered", sha: record.tip } });
  const other = docOf(record, sessionDocPath(claude));
  expect(other).toMatchObject({ ref: claude, host, spec: "alpha", title: "Verify" });
  const deps = fixture();
  expect(await managedBoard(dir, register, deps)).toMatchObject({ ok: true, value: { kind: "registered", sha: record.tip } });
  expect(await managedBoard(dir, field, deps)).toMatchObject({ ok: true, value: { kind: "landed", sha: record.tip } });
  expect(docOf(record, spec)).toHaveProperty("ship", "hold-for-review");
  expect(docOf(record, path)).toMatchObject({ ref: claimant, host, mode: "review", title: "Verify" });
  for (let count = 0; count < 2; count++) expect(await managedBoard(dir, end, deps)).toMatchObject({ ok: true, value: { kind: "ended" } });
  expect(docOf(record, path)).toBeUndefined();
  expect(docOf(record, sessionDocPath(claude))).toEqual(other);
});

test("a stale stamp or changed generation on retry leaves other work untouched", async () => {
  const deps = fixture();
  const record = checkout.record;
  const next = { ...session, lastWriteAt: "2026-12-11T12:00:01Z" };
  const initial = seedRecord(record, { [path]: next });
  expect((await managedBoard(dir, field, deps)).ok).toBeFalse();
  expect((await managedBoard(dir, end, deps)).ok).toBeFalse();
  expect(record.tip).toBe(initial);
  seedRecord(record, { [path]: session });
  record.racerBeforeNextPush = () => {
    tree.write(floor, "{}");
    seedRecord(record, { "other.json": { data: true } });
  };
  expect((await managedBoard(dir, field, deps)).ok).toBeFalse();
  expect(docOf(record, spec)).not.toHaveProperty("ship");
  expect(listOutbox(queue)).toHaveLength(0);
});

test("offline registration and end never queue, only the qualified field intent does", async () => {
  const deps = fixture();
  const record = checkout.record;
  record.fetchTip();
  record.offline = true;
  for (const request of [register, end, { action: "sync", generation }] as const) {
    expect((await managedBoard(dir, request, deps)).ok).toBeFalse();
  }
  expect(listOutbox(queue)).toHaveLength(0);
  expect(await managedBoard(dir, field, deps)).toMatchObject({ ok: true, value: { kind: "queued", pending: 1 } });
  const entries = listOutbox(queue, [claimant.source, claude.source]);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ actor: { ref: claimant, host }, command: "field", args: { ...field.intent, expected: null } });
  expect(entries[0]?.blocked).toBeUndefined();
  expect(docOf(record, spec)).not.toHaveProperty("ship");
});

test("a definitive rejection leaves no intent, a lost response preserves evidence even if authority changes", async () => {
  const deps = fixture();
  const { record } = checkout;
  record.push = () => ({ kind: "failed", reason: "access denied" });
  expect(await managedBoard(dir, field, deps)).toEqual({ ok: false, reason: "access denied", attemptedBy: { ref: claimant, host } });
  expect((await managedBoard(dir, register, deps)).ok).toBeFalse();
  expect(listOutbox(queue)).toHaveLength(0);
  record.push = () => {
    tree.write(floor, "{}");
    return { kind: "offline", reason: "lost" };
  };
  expect((await managedBoard(dir, field, deps)).ok).toBeFalse();
  expect(listOutbox(queue, [claimant.source])).toMatchObject([{
    actor: { ref: claimant, host }, args: { ...field.intent, expected: null }, attempt: { commit: expect.any(String) },
  }]);
});

test("a fresh read after session removal must confirm absence on origin", async () => {
  const deps = fixture();
  const { record } = checkout;
  seedRecord(record, { [path]: session });
  record.racerBeforeNextPush = () => record.failNextFetch();
  expect((await managedBoard(dir, end, deps)).ok).toBeFalse();
  expect(docOf(record, path)).toBeUndefined();
  expect((await managedBoard(dir, end, deps)).ok).toBeTrue();
});

test("status observes without fetching and sync requires a verified origin tip", async () => {
  const deps = fixture();
  const { record } = checkout;
  expect(await managedBoard(dir, { action: "status", generation }, deps)).toMatchObject({
    ok: true, value: { kind: "status", pending: 0 },
  });
  expect(record.fetches).toBe(0);
  tree.write(".git/spec-board/record/" + record.tip + RECORD_COPY_SUFFIX + "/meta.json", "{}");
  expect(await managedBoard(dir, { action: "sync", generation }, deps)).toMatchObject({
    ok: true, value: { kind: "synced", sha: record.tip },
  });
});

test("lost Claude process evidence blocks a send after the field is read", async () => {
  const deps = fixture(claude);
  const { record } = checkout;
  const tip = record.tip;
  deps.readClaudeInitiator = () => ({ ok: true, value: { binding: record.fetches ? claimant : claude } });
  expect((await managedBoard(dir, field, deps)).ok).toBeFalse();
  expect(record.fetches).toBeGreaterThan(0);
  expect(record.tip).toBe(tip);
});

test("unknown fields, file-backed specs and newer layouts do not fall through to a file write", async () => {
  const deps = fixture();
  tree.spec("files", { "progress.md": "File plan" });
  const { record } = checkout;
  for (const intent of [
    { ...field.intent, spec: "files" }, { ...field.intent, value: "unrecognized" }, { ...field.intent, expected: "stale" },
  ]) expect((await managedBoard(dir, { ...field, intent }, deps)).ok).toBeFalse();
  const tip = seedRecord(record, { [META_PATH]: { layout: RECORD_LAYOUT + 1 } });
  expect((await managedBoard(dir, field, deps)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  expect(listOutbox(queue)).toHaveLength(0);
});

test("PR publication never falls back to live queries without an authorized reader", async () => {
  const record = checkout.record;
  const deps = fixture();
  const prior = record.tip;
  const request = { action: "pr-sync", generation, spec: "alpha", group: "A", number: 1, headRefOid: "a".repeat(40) } as const;
  expect(await managedBoard(dir, request, deps)).toMatchObject({ ok: false, reason: "verified PR reader required" });
  expect(record.tip).toBe(prior);
});

test("a status-only request without approval never falls through to broader PR maintenance", async () => {
  const deps = fixture();
  const result = await managedBoard(dir, { action: "pr-status", generation }, deps);
  expect(result).toMatchObject({ ok: false, reason: "Exact PR sync approval required." });
  expect(checkout.record.fetches).toBe(0);
});
