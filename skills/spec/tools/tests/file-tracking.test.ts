import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { cycleSessionChanges } from "../runtime/codex/cycle-readers";
import type { NativeWorkspace } from "../runtime/codex/managed";
import type { WriterProjectEvidence } from "../runtime/codex/writer-pair";
import { sessionKey } from "../runtime/identity";
import type { SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const own = { source: LOCAL_CODEX, id: "owner" };
const peer = { source: LOCAL_CODEX, id: "other" };
const holder = { user: "owner", host: "laptop" };
let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

function fixture() {
  const root = realpathSync(tree.root);
  const [cwd, linked, from, to] = ["repo", "linked", "outside", "repo-other"].map(name => join(root, name));
  if (!cwd || !linked || !from || !to) throw Error("missing workspace");
  for (const dir of [cwd, linked, from, to, join(linked, "subdir")]) mkdirSync(dir);
  const alias = join(root, "alias");
  symlinkSync(linked, alias);
  const before: SessionSnapshot = {
    sessions: [runtimeSession(own, { cwd, status: "busy" }), runtimeSession(peer, { cwd: from })],
    coverage: [LOCAL_CODEX, CLAUDE_CODE_SOURCE].map(source => ({ source, state: "complete" })),
  };
  const project: WriterProjectEvidence = {
    holder, currentPath: cwd, protectedWorkspaces: [{ path: cwd }, { path: linked }], localJobs: [],
    physicalDirectories: new Map([[cwd, cwd], [from, from]]), startDirs: new Map(),
    documents: [], remoteDocuments: [], activeRegistrations: [],
  };
  const fresh: NativeWorkspace = { snapshot: { ...before, sessions: [before.sessions[0]!, runtimeSession(peer, { cwd: to })] },
    startDirs: new Map(), claudeProcesses: new Map() };
  return { root, cwd, linked, from, to, alias, before, fresh, project };
}

test("an unrelated Codex directory change is eligible only outside every protected checkout", () => {
  const { root, cwd, linked, from, alias, before, fresh, project } = fixture();
  expect(cycleSessionChanges(own, project, before, fresh)).toEqual([sessionKey(peer)]);
  expect(cycleSessionChanges(own, project, before, { ...fresh, snapshot: before })).toEqual([]);
  for (const path of [root, cwd, linked, join(linked, "subdir"), alias, join(alias, "subdir"), join(root, "missing")]) {
    fresh.snapshot.sessions[1]!.cwd = path;
    expect(cycleSessionChanges(own, project, before, fresh)).toBeUndefined();
    const reversed = { ...project, physicalDirectories: new Map([[path, path], [from, from]]) };
    expect(cycleSessionChanges(own, reversed, fresh.snapshot, { ...fresh, snapshot: before })).toBeUndefined();
  }
});

test("claims, registrations, jobs, starts and incomplete placement all keep the moving thread in scope", () => {
  const { before, fresh, project, linked } = fixture();
  const document = claimDocument({ ref: peer });
  const starts = new Map([[sessionKey(peer), linked]]);
  for (const attachment of [
    { documents: [document] }, { remoteDocuments: [{ document, holder, sha: "a".repeat(40) }] },
    { localJobs: [peer] }, { activeRegistrations: [{ ref: peer, host: holder.host }] },
    { startDirs: starts }, { physicalDirectories: new Map() }, { protectedWorkspaces: [] },
  ]) expect(cycleSessionChanges(own, { ...project, ...attachment }, before, fresh)).toBeUndefined();
  expect(cycleSessionChanges(own, project, before, { ...fresh, startDirs: starts })).toBeUndefined();
  expect(cycleSessionChanges(peer, project, before, fresh)).toBeUndefined();
});

test("arrival, departure, missing coverage and connected sessions never qualify as unrelated movement", () => {
  const { before, fresh, project, to } = fixture();
  const arrived = runtimeSession({ ...peer, id: "new" }, { cwd: to });
  const [caller, other] = fresh.snapshot.sessions;
  if (!caller || !other) throw Error("missing session");
  for (const sessions of [[caller], [caller, arrived], [caller, other, arrived], [caller, other, other]]) {
    expect(cycleSessionChanges(own, project, before, { ...fresh, snapshot: { ...fresh.snapshot, sessions } })).toBeUndefined();
  }
  const incomplete: SessionSnapshot = { sessions: [caller, other], coverage: [{ source: LOCAL_CODEX, state: "complete" }] };
  expect(cycleSessionChanges(own, project, before, { ...fresh, snapshot: incomplete })).toBeUndefined();
  for (const relation of ["parent", "continuation"] as const) {
    const connected = { ...arrived, [relation]: peer };
    const prior = { ...before, sessions: [...before.sessions, connected] };
    const next = { ...fresh.snapshot, sessions: [caller, other, connected] };
    expect(cycleSessionChanges(own, project, prior, { ...fresh, snapshot: next })).toBeUndefined();
    expect(cycleSessionChanges(own, project, before, { ...fresh,
      snapshot: { ...fresh.snapshot, sessions: [caller, { ...other, [relation]: own }] },
    })).toBeUndefined();
  }
});
