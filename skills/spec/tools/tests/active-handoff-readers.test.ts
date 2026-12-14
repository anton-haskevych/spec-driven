import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { ClaudeEntryReceipt } from "../runtime/claude/active-capture";
import { handoffScope } from "../runtime/claude/active-handoff-readers";
import type { NativeWorkspace } from "../runtime/codex/managed";
import type { WriterInventory } from "../runtime/codex/writer-project";
import { sessionKey } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("handoff-readers-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const root = realpathSync(tree.root);
  const cwd = join(root, "work");
  const linked = join(root, "linked");
  const external = join(root, "work-other");
  const alias = join(root, "alias");
  for (const dir of [cwd, linked, external]) mkdirSync(dir);
  symlinkSync(linked, alias);
  const ref = legacyClaudeRef("caller");
  const caller: ClaudeEntryReceipt = {
    kind: "claude-entry", selectionId: "current", cwd, ref, pid: 123, procStart: "first", scope: "user",
    common: join(cwd, ".git"), gitDir: join(cwd, ".git"), assetsAtEntry: { root, version: "1", revision: "test" },
  };
  const inventory: WriterInventory = {
    currentPath: cwd, protectedWorkspaces: [{ path: cwd }, { path: linked }], holder: { host: "mac", user: "owner" },
    documents: [], remoteDocuments: [], activeRegistrations: [], localJobs: [],
  };
  const own = runtimeSession(ref, { cwd, status: "busy" });
  const incoming = runtimeSession({ source: LOCAL_CODEX, id: ref.id }, { cwd: external });
  const before: NativeWorkspace = {
    startDirs: new Map(), claudeProcesses: new Map([[sessionKey(ref), { pid: caller.pid, procStart: caller.procStart }]]),
    snapshot: { sessions: [own], coverage: [CLAUDE_CODE_SOURCE, LOCAL_CODEX].map(source => ({ source, state: "complete" })) },
  };
  const after = structuredClone(before);
  after.snapshot.sessions = [own, incoming];
  const check = (evidence: Partial<WriterInventory> = {}) => handoffScope(caller, { ...inventory, ...evidence }, before, after);
  return { caller, inventory, before, after, own, incoming, alias, check };
}

test("an independent Codex arrival leaves both full snapshots intact, a missing client refuses", () => {
  const { caller, inventory, before, after, check } = fixture();
  const original = structuredClone([before, after]);
  expect(check()).toBeTrue();
  expect(handoffScope(caller, inventory, after, before)).toBeFalse();
  expect([before, after]).toEqual(original);
});

test("an arrival cannot hide an occupied worktree, missing directory, or participating writer", () => {
  const { inventory, incoming, alias, check } = fixture();
  const { ref, cwd } = incoming;
  for (const path of [inventory.currentPath, alias, join(cwd, "missing")]) {
    incoming.cwd = path;
    expect(check()).toBeFalse();
  }
  incoming.cwd = cwd;
  const document = claimDocument({ ref, workspace: cwd });
  const { holder } = inventory;
  for (const evidence of [
    { documents: [document] }, { remoteDocuments: [{ document, holder, sha: "a".repeat(40) }] },
    { activeRegistrations: [{ ref, host: holder.host }] }, { localJobs: [ref] },
  ]) expect(check(evidence)).toBeFalse();
});

test("an arrival never excuses incomplete coverage, ambiguous identity or changed caller evidence", () => {
  const { caller, inventory, before, after, own, incoming, check } = fixture();
  const changed = (delta: Partial<NativeWorkspace>) => handoffScope(caller, inventory, before, { ...after, ...delta });
  expect(changed({ claudeProcesses: new Map() })).toBeFalse();
  expect(changed({ startDirs: new Map([[sessionKey(own.ref), own.cwd]]) })).toBeFalse();
  for (const sessions of [
    [own, incoming, incoming], [own, { ...incoming, parent: own.ref }], [own, { ...incoming, continuation: own.ref }],
    [{ ...own, cwd: incoming.cwd }, incoming], [{ ...own, attention: "approval" }, incoming],
  ] as const) expect(changed({ snapshot: { ...after.snapshot, sessions } })).toBeFalse();
  after.snapshot.coverage = [{ source: LOCAL_CODEX, state: "unavailable", reason: "offline" }];
  expect(check()).toBeFalse();
});
