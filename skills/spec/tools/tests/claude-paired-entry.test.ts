import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { ClaudeEntryReceipt } from "../runtime/claude/active-capture";
import { currentClaudeWriter, matchesClaudeClaim } from "../runtime/claude/paired-entry";
import type { NativeWorkspace } from "../runtime/codex/managed";
import type { WriterProjectEvidence } from "../runtime/codex/writer-pair";
import { sessionKey } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";

const ref = legacyClaudeRef("caller");
const namesake = { source: LOCAL_CODEX, id: ref.id };
const cwd = "/repo";
const common = "/repo/.git";
const processPin = { pid: 1234, procStart: "Thu Oct  1 22:53:33 2026" };

function fixture() {
  const receipt: ClaudeEntryReceipt = {
    kind: "claude-entry", selectionId: crypto.randomUUID(), scope: "user", ref, cwd, common, gitDir: common,
    ...processPin, assetsAtEntry: { root: "/claude", version: "1.0.0", revision: "sha256:" + "a".repeat(64) },
  };
  const startDirs = new Map<string, string>();
  const project: WriterProjectEvidence = {
    currentPath: cwd, protectedWorkspaces: [{ path: cwd }, { path: "/linked" }],
    physicalDirectories: new Map([[cwd, cwd], ["/alias", "/linked/sub"], ["/repo-other", "/repo-other"]]),
    startDirs, holder: { host: "local", user: "owner" }, localJobs: [], documents: [], remoteDocuments: [],
    activeRegistrations: [],
  };
  const caller = runtimeSession(ref, { cwd, status: "busy" });
  const workspace: NativeWorkspace = {
    claudeProcesses: new Map([[sessionKey(ref), processPin]]), startDirs,
    snapshot: { sessions: [caller], coverage: [CLAUDE_CODE_SOURCE, LOCAL_CODEX].map(source => ({ source, state: "complete" })) },
  };
  const check = () => currentClaudeWriter(receipt, project, workspace);
  return { check, workspace, caller, startDirs, project, receipt };
}

test("a current entry requires the same qualified busy caller and process, with complete coverage", () => {
  const { check, caller, workspace, receipt, project } = fixture();
  expect(check()).toBeTrue();
  for (const patch of [{ pid: 5678 }, { procStart: "later" }, { selectionId: "" }, { cwd: "/alias" }]) {
    expect(currentClaudeWriter({ ...receipt, ...patch }, project, workspace)).toBeFalse();
  }
  const { snapshot } = workspace;
  for (const sessions of [[], [caller, caller], [runtimeSession(namesake, { cwd, status: "busy" })],
    [runtimeSession(ref, { cwd })], [{ ...caller, parent: ref }], [{ ...caller, continuation: ref }]]) {
    snapshot.sessions = sessions;
    expect(check()).toBeFalse();
  }
  snapshot.sessions = [caller];
  snapshot.coverage = [{ source: CLAUDE_CODE_SOURCE, state: "complete" }, { source: LOCAL_CODEX, state: "verified-absent" }];
  expect(check()).toBeFalse();
});

test("an entry receipt never vouches for a second participant, including a moved claimant or job", () => {
  const { check, caller, workspace, startDirs, project } = fixture();
  for (const peer of [legacyClaudeRef("another"), namesake]) {
    for (const path of [cwd, "/alias"]) {
      workspace.snapshot.sessions = [caller, runtimeSession(peer, { cwd: path })];
      expect(check()).toBeFalse();
    }
    workspace.snapshot.sessions = [caller, runtimeSession(peer, { cwd: "/repo-other" })];
    expect(check()).toBeTrue();
    startDirs.set(sessionKey(peer), "/alias");
    expect(check()).toBeFalse();
    startDirs.clear();
    project.documents = [claimDocument({ ref: peer })];
    expect(check()).toBeFalse();
    project.documents = [];
    project.localJobs = [peer];
    expect(check()).toBeFalse();
    project.localJobs = [];
    project.activeRegistrations = [{ ref: peer, host: project.holder.host }];
    expect(check()).toBeFalse();
    project.activeRegistrations = [];
  }
});

const target = { spec: "alpha", phase: "1", generation: crypto.randomUUID() };
const originKey = "origin";

function reservation(owner: SessionRef = namesake, host = "local", claimGeneration: string = crypto.randomUUID()) {
  const holder = { host, user: "owner" };
  const sha = "b".repeat(40);
  const document = claimDocument({ ref: owner });
  const record = { ...document.record, holder, claimGeneration };
  const remote = { document: { ...document, record }, sha, holder };
  const local = { ...document, record: { ...record, originKey, originClaimSha: sha } };
  return { local, remote, originKey };
}

test("plain take requires an empty local and origin slot, even for an absent or identical claimant", () => {
  const { receipt, project } = fixture();
  const take = () => matchesClaudeClaim(receipt, project, originKey, { ...target, action: "take" });
  project.documents = [claimDocument({ phase: "2" })];
  expect(take()).toBeTrue();
  for (const owner of [ref, namesake]) {
    const { local, remote } = reservation(owner);
    project.documents = [local];
    expect(take()).toBeFalse();
    project.remoteDocuments = [remote];
    expect(take()).toBeFalse();
    project.documents = [];
    expect(take()).toBeFalse();
    project.remoteDocuments = [];
  }
});

test("takeover requires an exact qualified owner and generation, including any local mirror", () => {
  const { receipt, project } = fixture();
  const expected = reservation();
  const { local, remote } = expected;
  const takeover = { ...target, action: "takeover", expected } as const;
  const check = () => matchesClaudeClaim(receipt, project, originKey, takeover);
  project.documents = [local];
  expect(check()).toBeFalse();
  project.remoteDocuments = [remote];
  expect(check()).toBeTrue();
  expect(matchesClaudeClaim(receipt, project, "changed", takeover)).toBeFalse();
  expect(matchesClaudeClaim(receipt, project, originKey, { ...takeover, action: "release" })).toBeFalse();
  for (const changed of [reservation(), reservation(ref), reservation(namesake, "another")]) {
    project.documents = [changed.local];
    project.remoteDocuments = [changed.remote];
    expect(check()).toBeFalse();
  }
  project.documents = [local, local];
  project.remoteDocuments = [remote];
  expect(check()).toBeFalse();
  project.documents = [];
  expect(check()).toBeFalse();
  const remoteOnly = { ...takeover, expected: { remote, originKey } };
  expect(matchesClaudeClaim(receipt, project, originKey, remoteOnly)).toBeTrue();
  for (const generation of ["", " ", " trailing "]) {
    remote.document.record.claimGeneration = generation;
    expect(matchesClaudeClaim(receipt, project, originKey, remoteOnly)).toBeFalse();
  }
});

test("a release cannot use the same caller's previous generation or a conflicting holder", () => {
  const { receipt, project } = fixture();
  const expected = reservation(ref);
  const release = { ...target, action: "release", expected } as const;
  const check = () => matchesClaudeClaim(receipt, project, originKey, release);
  const replacement = reservation(ref);
  project.documents = [replacement.local];
  project.remoteDocuments = [replacement.remote];
  expect(check()).toBeFalse();
  project.documents = [expected.local];
  project.remoteDocuments = [expected.remote];
  expect(check()).toBeTrue();
  expected.remote.document.record.holder = { host: "other", user: "owner" };
  expect(check()).toBeFalse();
});

test("release and takeover previews distinguish the caller from namesakes on another host or runtime", () => {
  const { receipt, project } = fixture();
  const preview = (action: "release" | "takeover") =>
    matchesClaudeClaim(receipt, project, originKey, { ...target, action: "preview", for: action });
  for (const [owner, host, mine] of [[ref, "local", true], [ref, "other", false], [namesake, "local", false]] as const) {
    const { local, remote } = reservation(owner, host);
    project.documents = [local];
    project.remoteDocuments = [remote];
    expect(preview("release")).toBe(mine);
    expect(preview("takeover")).toBe(!mine);
    local.record.claimGeneration = crypto.randomUUID();
    expect(preview("release")).toBeFalse();
    expect(preview("takeover")).toBeFalse();
  }
});
