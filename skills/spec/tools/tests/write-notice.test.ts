import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { phaseCommand } from "../commands/phase";
import { phaseDocPath } from "../plan/kinds";
import { planMemoryFor, planMemoryForSession } from "../plan/plan-version";
import { RECORD_LAYOUT } from "../record/layout";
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

const memoryOf = (ref: SessionRef) => planMemoryFor(envOf(ref), tree.root);
const envOf = (ref: SessionRef) => ref.source.runtime === "codex" ? { CODEX_THREAD_ID: ref.id } : { CLAUDE_CODE_SESSION_ID: ref.id };

function rename(ref: SessionRef, title: string) {
  return phaseCommand(tree.root, ["set", "alpha", "1", "--title", title], {
    ...checkout, now, memory: memoryOf(ref),
    env: envOf(ref),
  });
}

test("a session hears of other people's changes before its own, never of its own", async () => {
  expect(await rename(claude, "Mine")).toContain("plan v2");
  expect(memoryOf(claude)?.shown("alpha")?.version).toBe(2);
  expect(docOf(checkout.record, sessionDocPath(claude))).toMatchObject({ ref: claude, planVersion: 2 });
  for (const ref of [own, peer]) expect(planMemoryForSession(ref, tree.root).specs()).toEqual([]);
  seedRecord(checkout.record, joinedDocs("alpha", [phaseDoc({ title: "Mine" }), phaseDoc({ id: "2" })], { layout: RECORD_LAYOUT, planVersion: 3 }));
  expect(await rename(claude, "Mine")).toStartWith("Plan changed since this session loaded it (v2 → v3): phase 2 added");
  expect(await rename(claude, "Mine")).toStartWith("set: phase 1 already");
});

test("a change that no longer fits is told to its session with its next one, once", async () => {
  await rename(claude, "Before");
  checkout.record.offline = true;
  expect(await rename(claude, "Mine")).toEndWith("saved here, not sent yet");
  checkout.record.offline = false;
  seedRecord(checkout.record, joinedDocs("alpha", [phaseDoc({ id: "2" })], { layout: RECORD_LAYOUT, planVersion: 2 }));
  checkout.record.landFromAnotherMachine([{ path: phaseDocPath("alpha", "1"), text: undefined }]);
  const next = () => phaseCommand(tree.root, ["set", "alpha", "2", "--title", "Next"], { ...checkout, now, env: envOf(claude) });
  await next();
  expect(await next()).toContain("Your set on alpha phase 1 was not kept");
  expect(await next()).not.toContain("not kept");
});
