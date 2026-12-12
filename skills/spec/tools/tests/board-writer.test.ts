import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { joinCommand } from "../commands/join";
import { recordCommand } from "../commands/record";
import { sessionCommand } from "../commands/session";
import { gitAt } from "../core/git";
import { phaseDocPath, validateRecordDoc } from "../plan/kinds";
import { planMemoryFor, planMemoryForSession } from "../plan/plan-version";
import { RECORD_LAYOUT } from "../record/layout";
import { flushOutbox, listOutbox, outboxDir, queueIntent, sendIntent } from "../record/outbox";
import type { SessionRef } from "../runtime/sessions";
import type { BoardSession } from "../sessions/board-writer";
import { boardStamp } from "../sessions/facts";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, joinDeps, phaseDeps, recordDeps } from "./command-deps";
import { docOf, fakeRecord, seedRecord, viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, sessionDoc } from "./record-factories";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

const claude = legacyClaudeRef("s1");
const own: SessionRef = { id: claude.id, source: { runtime: "codex", key: "local" } };
const peer: SessionRef = { ...own, source: { ...own.source, key: "other" } };
const env = { CODEX_THREAD_ID: own.id };
const now = () => new Date("2026-12-11T12:00:00Z");
const host = hostname();
const path = sessionDocPath(own);
const session = sessionDoc({ ref: own, host, who: "spec-tests" });
const lost = { ok: false, reason: "writer generation changed" } as const;
const held = { ok: true, value: true } as const;
const boardSession: BoardSession = { own, sources: [own.source, claude.source], verifyLease: () => held };
let tree: Tree;
beforeEach(() => { tree = createTree("spec-board-writer-"); });
afterEach(() => tree.cleanup());

test("a managed session needs matching native evidence, configured source and current lease", async () => {
  const checkout = fakeCheckout({ commonDir: tree.root });
  const tip = seedRecord(checkout.record, { [path]: session });
  for (const override of [
    { env: {} }, { env: { ...env, CLAUDE_CODE_SESSION_ID: own.id } }, { env: { CODEX_THREAD_ID: "other" } },
    { boardSession: { ...boardSession, own: peer } }, { boardSession: { ...boardSession, verifyLease: () => lost } },
  ]) {
    const deps = { ...checkout, env, now, boardSession, ...override };
    expect(await sessionCommand(tree.root, ["end"], phaseDeps(deps))).toContain("not ended");
    expect(await recordCommand(tree.root, ["sync"], recordDeps(deps))).not.toContain("synced");
  }
  expect(checkout.record.fetches).toBe(0);
  expect(checkout.record.tip).toBe(tip);
});

test("a managed Claude command without an environment ID requires current matching ancestry", async () => {
  const checkout = fakeCheckout({ commonDir: tree.root });
  const file = sessionDocPath(claude);
  const tip = seedRecord(checkout.record, { [file]: { ...session, ref: claude } });
  const bound = (binding?: SessionRef) => () => ({ ok: true, value: { binding } } as const);
  const verified: BoardSession = { ...boardSession, own: claude, readClaudeInitiator: bound(claude) };
  for (const override of [
    { boardSession: { ...boardSession, own: claude } },
    { boardSession: { ...verified, readClaudeInitiator: bound() } },
    { boardSession: { ...verified, readClaudeInitiator: bound(legacyClaudeRef("other")) } },
    { boardSession: { ...verified, readClaudeInitiator: bound(own) } },
    { boardSession: { ...verified, readClaudeInitiator: bound({ ...claude, source: { ...claude.source, key: "other" } }) } },
    { boardSession: { ...boardSession, readClaudeInitiator: bound(own) } },
    { boardSession: { ...verified, verifyLease: () => lost } },
    { env }, { env: { CLAUDE_CODE_SESSION_ID: "other" } },
  ]) {
    const deps = phaseDeps({ ...checkout, env: {}, now, boardSession: verified, ...override });
    expect(await sessionCommand(tree.root, ["end"], deps)).toContain("not ended");
  }
  expect(checkout.record.fetches).toBe(0);
  expect(checkout.record.tip).toBe(tip);
});

test("a refused push cannot retry after losing the writer generation", async () => {
  const checkout = fakeCheckout({ commonDir: tree.root });
  seedRecord(checkout.record, { [path]: session });
  let current = true;
  checkout.record.racerBeforeNextPush = () => {
    seedRecord(checkout.record, { "other.json": { changed: true } });
    current = false;
  };
  const deps = phaseDeps({ ...checkout, env, now, boardSession: { ...boardSession, verifyLease: () => current ? held : lost } });
  expect(await sessionCommand(tree.root, ["end"], deps)).toContain(lost.reason);
  expect(docOf(checkout.record, path)).toEqual(session);
});

test("a direct stamp cannot reuse cached facts after losing its generation", () => {
  const checkout = fakeCheckout({ commonDir: tree.root });
  let current = true;
  const deps = { env, boardSession: { ...boardSession, verifyLease: () => current ? held : lost } };
  const stamp = boardStamp(gitAt(tree.root, checkout.runner), deps, tree.root, now());
  const plan = stamp(() => ({ ops: [{ op: "replace", path: "item.json", doc: { value: 1 } }] }));
  expect(plan(viewOf({}))).toMatchObject({ alongside: [{ path, doc: { ref: own } }] });
  current = false;
  expect(plan(viewOf({}))).toEqual({ refused: lost.reason });
});

test("a stale stamp or remote namesake cannot be removed by a managed session", async () => {
  const checkout = fakeCheckout({ commonDir: tree.root });
  for (const override of [{ lastWriteAt: "2026-12-11T12:00:01Z" }, { host: "remote" }, { ref: peer }]) {
    const tip = seedRecord(checkout.record, { [path]: { ...session, ...override } });
    expect(await sessionCommand(tree.root, ["end"], phaseDeps({ ...checkout, env, now, boardSession }))).toContain("not ended");
    expect(checkout.record.tip).toBe(tip);
  }
});

test("a direct import and its stamp name the same qualified session", async () => {
  const checkout = fakeCheckout({ commonDir: tree.root });
  withSettings(tree);
  joinedFiles(tree, [phaseDoc()]);
  tree.write("docs/specs/alpha/phases/phase-1.md", "## Deliverables\n\n- [x] Do the thing\n");
  seedRecord(checkout.record, joinedDocs("alpha", [phaseDoc()], { layout: RECORD_LAYOUT }));
  const deps = joinDeps({ ...checkout, env, now, boardSession });
  expect(await joinCommand(tree.root, ["alpha", "--from-tree"], deps)).toContain("recorded 1 tick");
  expect(docOf(checkout.record, phaseDocPath("alpha", "1"))).toMatchObject({ tasks: [{ doneBySession: { ref: own, host } }] });
  expect(docOf(checkout.record, path)).toMatchObject({ ref: own, host, spec: "alpha" });
});

test("a new change cannot impersonate a peer, a lost lease or unconfigured source cannot replay", async () => {
  const record = fakeRecord();
  const dir = outboxDir(tree.root);
  const intent = { actor: { ref: claude, host }, session: claude.id, command: "fixture", args: {} };
  const runners = { fixture: () => { throw Error("must refuse before running"); } };
  const options = { boardSession, validate: validateRecordDoc };
  expect(await sendIntent(record, dir, intent, runners, options, now())).toHaveProperty("kind", "refused");
  queueIntent(dir, { ...intent, actor: { ref: peer, host } }, now());
  queueIntent(dir, { ...intent, actor: { ref: own, host: "remote" } }, now());
  expect(await flushOutbox(record, dir, runners, options)).toMatchObject({ sent: 0, pending: 2 });
  queueIntent(dir, intent, now());
  await flushOutbox(record, dir, runners, { ...options, boardSession: { ...boardSession, verifyLease: () => lost } });
  expect(listOutbox(dir)).toHaveLength(3);
});

test("plan notices and fetch times follow the source, retaining existing Claude files", () => {
  const memory = planMemoryForSession(own, tree.root);
  memory.show("alpha", { version: 2, phases: [] });
  memory.triedFetch(now(), true);
  expect(planMemoryForSession(own, tree.root).shown("alpha")?.version).toBe(2);
  for (const ref of [peer, claude]) {
    expect(planMemoryForSession(ref, tree.root).specs()).toEqual([]);
    expect(planMemoryForSession(ref, tree.root).lastFetch()).toBeUndefined();
  }
  planMemoryForSession(claude, tree.root).show("alpha", { version: 3, phases: [] });
  expect(planMemoryFor({ CLAUDE_CODE_SESSION_ID: claude.id }, tree.root)?.shown("alpha")?.version).toBe(3);
});
