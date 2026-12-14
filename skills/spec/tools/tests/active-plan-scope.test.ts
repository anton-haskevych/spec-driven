import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { ClaudeEntryReceipt } from "../runtime/claude/active-capture";
import { planScope } from "../runtime/claude/active-plan-scope";
import type { NativeWorkspace } from "../runtime/codex/managed";
import type { WriterInventory } from "../runtime/codex/writer-project";
import { sessionKey } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("active-plan-scope-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const root = realpathSync(tree.root);
  const cwd = join(root, "pilot");
  const outside = join(root, "pilot-other");
  const linked = join(root, "linked");
  const alias = join(root, "alias");
  for (const path of [cwd, outside, linked]) mkdirSync(path);
  symlinkSync(linked, alias);
  const ref = legacyClaudeRef("caller");
  const peer = legacyClaudeRef("other");
  const caller: ClaudeEntryReceipt = {
    kind: "claude-entry", selectionId: crypto.randomUUID(), ref, cwd, scope: "user", common: join(cwd, ".git"),
    gitDir: join(cwd, ".git"), pid: 123, procStart: "first", assetsAtEntry: { root, version: "1", revision: "test" },
  };
  const inventory: WriterInventory = {
    currentPath: cwd, protectedWorkspaces: [{ path: cwd }, { path: linked }], holder: { host: "mac", user: "owner" },
    documents: [], remoteDocuments: [], activeRegistrations: [], localJobs: [],
  };
  const own = runtimeSession(ref, { cwd, status: "busy" });
  const other = runtimeSession(peer, { cwd: outside });
  const startDirs = new Map<string, string>();
  const processes = new Map([[sessionKey(ref), { pid: caller.pid, procStart: caller.procStart }]]);
  const workspace: NativeWorkspace = { startDirs, claudeProcesses: processes, snapshot: {
    sessions: [own], coverage: [CLAUDE_CODE_SOURCE, LOCAL_CODEX].map(source => ({ source, state: "complete" })),
  } };
  const check = () => planScope(caller, inventory, workspace);
  const baseline = check();
  expect(typeof baseline).toBe("object");
  workspace.snapshot.sessions = [own, other];
  processes.set(sessionKey(peer), { pid: 124, procStart: "second" });
  return { check, baseline, inventory, workspace, startDirs, processes, peer, ref, outside, other, alias };
}

test("only a verified unrelated Claude process can come and go or restart without invalidating the plan", () => {
  const { check, baseline, startDirs, processes, peer, ref, outside, workspace } = fixture();
  startDirs.set(sessionKey(peer), outside);
  expect(check()).toEqual(baseline);
  processes.set(sessionKey(peer), { pid: 124, procStart: "restarted" });
  expect(check()).toEqual(baseline);
  startDirs.set(sessionKey(ref), outside);
  expect(check()).not.toEqual(baseline);
  startDirs.clear();
  workspace.snapshot.sessions = [...workspace.snapshot.sessions, runtimeSession({ source: LOCAL_CODEX, id: peer.id }, { cwd: outside })];
  expect(check()).toEqual(baseline);
  processes.set(sessionKey(ref), { pid: 123, procStart: "restarted" });
  expect(check()).toBe("caller");
});

test("unknown paths, missing process evidence and incomplete coverage refuse", () => {
  const { check, processes, peer, other, outside, workspace } = fixture();
  other.cwd = join(outside, "missing");
  expect(check()).toBe("directories");
  other.cwd = outside;
  workspace.snapshot.coverage = [{ source: LOCAL_CODEX, state: "unavailable", reason: "offline" }];
  expect(check()).toBe("participation");
  processes.delete(sessionKey(peer));
  expect(check()).toBe("process-coverage");
});

test("loading or unloading an unrelated Codex thread keeps only the approved Claude writer in scope", () => {
  const { check, baseline, inventory, workspace, outside, alias } = fixture();
  const ref = { source: LOCAL_CODEX, id: "other-project" };
  const thread = runtimeSession(ref, { cwd: outside, status: "busy" });
  const initial = workspace.snapshot.sessions;
  workspace.snapshot.sessions = [...initial, thread];
  expect(check()).toEqual(baseline);
  thread.cwd = join(outside, "missing");
  expect(check()).toBe("directories");
  thread.cwd = inventory.currentPath;
  expect(check()).toBe("participation");
  thread.cwd = alias;
  expect(check()).toBe("participation");
  thread.cwd = outside;
  inventory.activeRegistrations = [{ ref, host: inventory.holder.host }];
  expect(check()).toBe("participation");
  inventory.activeRegistrations = [];
  inventory.documents = [claimDocument({ ref })];
  expect(check()).toBe("participation");
  inventory.documents = [];
  inventory.localJobs = [ref];
  expect(check()).toBe("participation");
  inventory.localJobs = [];
  workspace.snapshot.sessions = [...initial, thread, thread];
  expect(check()).toBe("participation");
  workspace.snapshot.sessions = initial;
  expect(check()).toEqual(baseline);
});

test("a linked cwd or start, registration, claim or pending job keeps an external peer relevant", () => {
  const { check, peer, inventory, startDirs, outside, other, alias } = fixture();
  other.cwd = alias;
  expect(check()).toBe("participation");
  other.cwd = outside;
  startDirs.set(sessionKey(peer), alias);
  expect(check()).toBe("participation");
  startDirs.clear();
  inventory.activeRegistrations = [{ ref: peer, host: inventory.holder.host }];
  expect(check()).toBe("participation");
  inventory.activeRegistrations = [];
  inventory.documents = [claimDocument({ ref: peer })];
  expect(check()).toBe("participation");
  inventory.documents = [];
  inventory.localJobs = [peer];
  expect(check()).toBe("participation");
});
