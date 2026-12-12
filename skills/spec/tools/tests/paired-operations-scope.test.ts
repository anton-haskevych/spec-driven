import { expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stateDirIn } from "../core/git";
import type { NativeWorkspace } from "../runtime/codex/managed";
import { unchangedClaims, writerPin } from "../runtime/codex/paired-operations-scope";
import type { WriterProjectEvidence, WriterSourceEvidence } from "../runtime/codex/writer-pair";
import { unchangedLocalWriters } from "../runtime/codex/writer-project-local";
import { sessionKey } from "../runtime/identity";
import { claimDocument, claimant, claudeSource, codexSource, runtimeSession } from "./runtime-claim-factories";
import { createTree } from "./tree";

const peer = { source: claudeSource, id: claimant.id };
const holder = { host: "here", user: "owner" };
const revisionAtLoad = "sha256:" + "1".repeat(64);
const selection = { kind: "claude-init", path: "/claude", revisionAtLoad } as const;
const document = claimDocument({ ref: peer });
const remote = { document, holder, sha: "a".repeat(40) };

function fixture(cwd = "/outside") {
  const project: WriterProjectEvidence = {
    currentPath: "/repo", holder, protectedWorkspaces: [{ path: "/repo" }, { path: "/linked" }],
    startDirs: new Map(), physicalDirectories: new Map([["/repo", "/repo"], [cwd, cwd]]),
    documents: [], remoteDocuments: [], localJobs: [], activeRegistrations: [],
  };
  const claude: WriterSourceEvidence = {
    source: claudeSource, cwd: "/repo", state: "complete", installations: [],
    sessions: [{ ref: peer, cwd, loaded: [selection] }],
  };
  const codex: WriterSourceEvidence = {
    ...claude, source: codexSource, sessions: [{ ref: claimant, cwd: "/repo", loaded: [
      { kind: "codex-skill", path: "/codex/skills/spec/SKILL.md", revisionAtLoad },
    ] }],
  };
  const workspace: NativeWorkspace = {
    snapshot: {
      sessions: [runtimeSession(), runtimeSession(peer, { cwd })],
      coverage: [codexSource, claudeSource].map(source => ({ source, state: "complete" })),
    },
    claudeProcesses: new Map([[sessionKey(peer), { pid: 4, procStart: "before" }]]), startDirs: new Map(),
  };
  const pin = () => writerPin(claimant, project, [claude, codex], workspace);
  function close() {
    workspace.snapshot.sessions = [runtimeSession()];
    workspace.claudeProcesses = new Map();
    claude.sessions = [];
  }
  return { project, claude, workspace, pin, close };
}

test("an unrelated chat can disappear but coverage and both installations stay pinned", () => {
  const f = fixture();
  const pin = f.pin();
  expect(pin?.writers.size).toBe(1);
  f.close();
  expect(f.pin()).toEqual(pin);
  f.claude.installations = [{ id: "replacement", version: "1", enabled: true, root: "/replacement" }];
  expect(f.pin()).not.toEqual(pin);
  f.workspace.snapshot.coverage = [{ source: codexSource, state: "complete" }];
  expect(f.pin()).toBeUndefined();
});

test("moving outside the checkout cannot hide changed local or origin claimants, jobs or registered writers", () => {
  for (const evidence of [{ documents: [document] }, { remoteDocuments: [remote] }, { localJobs: [peer] },
    { activeRegistrations: [{ ref: peer, host: holder.host }] }, { startDirs: new Map([[sessionKey(peer), "/repo"]]) }]) {
    const f = fixture();
    Object.assign(f.project, evidence);
    const pin = f.pin();
    expect(pin?.writers.size).toBe(2);
    f.claude.sessions = [{ ref: peer, cwd: "/outside", loaded: "not-participating" }];
    expect(f.pin()).not.toEqual(pin);
    f.close();
    expect(f.pin()).not.toEqual(pin);
  }
});

test("a linked checkout writer cannot resume under another process, lineage or package", () => {
  const f = fixture("/linked");
  const pin = f.pin();
  expect(pin?.writers.size).toBe(2);
  const before = f.workspace.claudeProcesses;
  f.workspace.claudeProcesses = new Map([[sessionKey(peer), { pid: 4, procStart: "after" }]]);
  expect(f.pin()).not.toEqual(pin);
  f.workspace.claudeProcesses = before;
  f.claude.sessions = [{ ref: peer, cwd: "/linked", loaded: [{ ...selection, path: "/other" }] }];
  expect(f.pin()).not.toEqual(pin);
  f.claude.sessions = [{ ref: peer, cwd: "/linked", loaded: [selection] }];
  f.workspace.snapshot.sessions = [runtimeSession(), runtimeSession(peer, { cwd: "/linked", continuation: claimant })];
  expect(f.pin()).not.toEqual(pin);
});

test("a changed claimant cannot hide behind the same writer set", () => {
  const { project } = fixture("/linked");
  project.remoteDocuments = [remote];
  const board = { documents: [], remoteDocuments: [{ ...remote, document: claimDocument() }] };
  expect(unchangedClaims(project, board)).toBeFalse();
  expect(unchangedClaims(project, board, { action: "take", spec: "alpha", phase: "2" })).toBeFalse();
  expect(unchangedClaims(project, { ...board, remoteDocuments: undefined })).toBeFalse();
});

test("a concurrent foreign lock or a new claim cannot be excused by the target lock", () => {
  const tree = createTree("paired-lock-");
  try {
    const { project } = fixture();
    const target = { action: "take", spec: "alpha", phase: "2" } as const;
    const claims = stateDirIn(tree.root, "claims");
    mkdirSync(claims, { recursive: true });
    writeFileSync(join(claims, "alpha#2.json.lock"), crypto.randomUUID());
    expect(unchangedLocalWriters(tree.root, project)).toBeFalse();
    expect(unchangedLocalWriters(tree.root, project, target)).toBeTrue();
    writeFileSync(join(claims, "alpha#1.json.lock"), crypto.randomUUID());
    expect(unchangedLocalWriters(tree.root, project, target)).toBeFalse();
    rmSync(join(claims, "alpha#1.json.lock"));
    writeFileSync(join(claims, "alpha#1.json"), JSON.stringify(document.record));
    expect(unchangedLocalWriters(tree.root, project, target)).toBeFalse();
  } finally { tree.cleanup(); }
});
