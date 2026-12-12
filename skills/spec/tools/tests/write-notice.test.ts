import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { phaseCommand } from "../commands/phase";
import { specDocPath } from "../plan/kinds";
import { planMemoryForSession } from "../plan/plan-version";
import { RECORD_LAYOUT } from "../record/layout";
import { listOutbox, outboxDir, queueIntent } from "../record/outbox";
import type { SessionRef } from "../runtime/sessions";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, type FakeCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, sessionDoc } from "./record-factories";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

const claude = legacyClaudeRef("same");
const own: SessionRef = { source: { runtime: "codex", key: "local" }, id: claude.id };
const peer: SessionRef = { source: { runtime: "codex", key: "other" }, id: claude.id };
const sources = [claude.source, own.source, peer.source];
const now = () => new Date("2026-12-11T12:00:00Z");
const host = hostname();
const registration = (ref: SessionRef, planVersion = 1) => sessionDoc({
  ref, host, spec: "alpha", who: "spec-tests", planVersion, lastWriteAt: "2026-12-11T11:59:59Z",
});
let tree: Tree;
let checkout: FakeCheckout;

beforeEach(() => {
  tree = createTree("spec-write-notice-");
  checkout = fakeCheckout({ commonDir: tree.root });
  withSettings(tree);
  joinedFiles(tree, [phaseDoc()]);
  seedRecord(checkout.record, {
    ...joinedDocs("alpha", [phaseDoc()], { layout: RECORD_LAYOUT, owner: "Taras" }),
    ...Object.fromEntries([own, peer, claude].map((ref) => [sessionDocPath(ref), registration(ref)])),
  });
});
afterEach(() => tree.cleanup());

function rename(ref: SessionRef, title: string) {
  return phaseCommand(tree.root, ["set", "alpha", "1", "--title", title], undefined, {
    ...checkout, now, memoryDir: tree.root,
    env: ref.source.runtime === "codex" ? { CODEX_THREAD_ID: ref.id } : { CLAUDE_CODE_SESSION_ID: ref.id },
    boardSession: { own: ref, sources, verifyLease: () => ({ ok: true, value: true }) },
  });
}

function afterPush(change: () => void) {
  const { record } = checkout;
  const push = record.push;
  record.push = (commit, lease) => {
    const result = push(commit, lease);
    if (result.kind === "pushed") {
      record.push = push;
      change();
    }
    return result;
  };
}

test("a peer fetch after push cannot silently acknowledge a later revision for the writer", async () => {
  afterPush(() => {
    seedRecord(checkout.record, {
      ...joinedDocs("alpha", [phaseDoc({ title: "Mine" }), phaseDoc({ id: "2" })], { layout: RECORD_LAYOUT, planVersion: 3 }),
      [sessionDocPath(peer)]: registration(peer, 3),
    });
    checkout.record.fetchTip();
  });
  expect(await rename(own, "Mine")).toContain("plan v2");
  expect(docOf(checkout.record, sessionDocPath(own))).toMatchObject({ ref: own, planVersion: 2 });
  expect(planMemoryForSession(own, tree.root).shown("alpha")?.version).toBe(2);
  for (const ref of [peer, claude]) expect(planMemoryForSession(ref, tree.root).specs()).toEqual([]);
  expect(await rename(own, "Mine")).toStartWith("Plan changed since this session loaded it (v2 → v3): phase 2 added");
  expect(await rename(own, "Mine")).toStartWith("set: phase 1 already");
});

test("another session's offline edit remains news when replayed by a same-ID writer", async () => {
  const dir = outboxDir(tree.root);
  afterPush(() => {
    queueIntent(dir, {
      session: claude.id, actor: { ref: claude, host }, command: "set",
      args: { spec: "alpha", phase: "1", fields: { title: "Offline" } },
    }, now());
  });
  expect(await rename(own, "Mine")).toContain("plan v2");
  expect(listOutbox(dir, sources)).toHaveLength(1);
  expect(await rename(own, "Offline")).toStartWith("Plan changed since this session loaded it (v2 → v3)");
  expect(listOutbox(dir, sources)).toHaveLength(0);
  expect(docOf(checkout.record, sessionDocPath(own))).toMatchObject({ ref: own, planVersion: 2 });
  expect(docOf(checkout.record, sessionDocPath(claude))).toEqual(registration(claude));
  expect(docOf(checkout.record, specDocPath("alpha"))).toMatchObject({ owner: "Taras", planVersion: 3 });
});
