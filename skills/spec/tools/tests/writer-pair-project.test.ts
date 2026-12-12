import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { discoverWriterPair, type WriterPairPort, type WriterProjectEvidence, type WriterSourceEvidence } from "../runtime/codex/writer-pair";
import { sessionKey } from "../runtime/identity";
import type { SessionSnapshot } from "../runtime/sessions";
import { writerSessionRefusal } from "../runtime/writer-state";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const own = { source: LOCAL_CODEX, id: "same" };
const peer = { source: CLAUDE_CODE_SOURCE, id: "same" };
const holder = { host: "laptop", user: "owner" };
const codexRoot = realpathSync(join(import.meta.dir, "../../../.."));
let tree: Tree;
let cwd: string, other: string, claudeRoot: string, revision: string, version: string;

beforeAll(() => {
  tree = createTree("project-pair-");
  const root = realpathSync(tree.root);
  cwd = join(root, "repo");
  other = join(root, "repo-other");
  mkdirSync(cwd);
  mkdirSync(other);
  claudeRoot = join(root, "claude");
  copyCandidateFiles(claudeRoot);
  const assets = inspectCandidate(claudeRoot);
  if (!assets.ok) throw Error(assets.reason);
  ({ revision, version } = assets.value);
});
afterAll(() => tree.cleanup());

function fixture(directory = other) {
  const snapshot: SessionSnapshot = {
    coverage: [own, peer].map(({ source }) => ({ source, state: "complete" })),
    sessions: [runtimeSession(own, { cwd }), runtimeSession(peer, { cwd: directory })],
  };
  const plugin = (root: string) => ({ id: "spec-driven@trial", enabled: true, root, version });
  const codex: WriterSourceEvidence = {
    source: own.source, cwd, state: "complete", installations: [plugin(codexRoot)],
    sessions: [{ ref: own, cwd, loaded: [{ kind: "codex-skill", path: join(codexRoot, "skills/spec/SKILL.md"), revisionAtLoad: revision }] }],
  };
  const selection = { kind: "claude-init", path: claudeRoot, revisionAtLoad: revision } as const;
  const row: WriterSourceEvidence["sessions"][number] = { ref: peer, cwd: directory, loaded: "not-participating" };
  const claude: WriterSourceEvidence = {
    source: peer.source, cwd, state: "complete", installations: [plugin(claudeRoot)], sessions: [row],
  };
  const project: WriterProjectEvidence = {
    currentPath: cwd, protectedWorkspaces: [{ path: cwd }], holder, startDirs: new Map(),
    physicalDirectories: new Map([[cwd, cwd], [other, other]]),
    documents: [], remoteDocuments: [], activeRegistrations: [], localJobs: [],
  };
  const state = { reads: 0, refresh: () => {} };
  const port: WriterPairPort = {
    async sessions() {
      return { ok: true, value: { own, initial: snapshot, async refreshSessions() {
        state.refresh();
        return { ok: true, value: snapshot };
      } } };
    },
    async readHost(_, source) { return { ok: true, value: source.runtime === "codex" ? codex : claude }; },
    async readProject() { state.reads++; return { ok: true, value: project }; },
  };
  return { run: () => discoverWriterPair(cwd, "codex", port), port, snapshot, project, row, selection, claude, state };
}

test("only explicit project observations can exclude unrelated chats from package checks", async () => {
  const { run, claude, row, selection, state, port } = fixture();
  claude.sessions = [];
  expect((await run()).ok).toBeTrue();
  expect(state.reads).toBe(2);
  row.loaded = [{ ...selection, revisionAtLoad: "sha256:" + "0".repeat(64) }];
  claude.sessions = [row];
  expect((await run()).ok).toBeTrue();
  delete port.readProject;
  expect((await run()).ok).toBeFalse();
});

test("active local writers outside the checkout require a current matching package", async () => {
  const attached: Partial<WriterProjectEvidence>[] = [
    { documents: [claimDocument({ ref: peer })] },
    { remoteDocuments: [{ document: claimDocument({ ref: peer }), holder, sha: "a".repeat(40) }] },
    { activeRegistrations: [{ ref: peer, host: "LAPTOP" }] },
    { localJobs: [peer] },
  ];
  for (const evidence of attached) {
    const { run, project, row, claude, selection } = fixture();
    Object.assign(project, evidence);
    expect((await run()).ok).toBeFalse();
    claude.sessions = [];
    expect((await run()).ok).toBeFalse();
    claude.sessions = [row];
    row.loaded = [{ ...selection, revisionAtLoad: "sha256:" + "0".repeat(64) }];
    expect((await run()).ok).toBeFalse();
    row.loaded = [{ ...selection, path: codexRoot }];
    expect((await run()).ok).toBeFalse();
    row.loaded = [selection];
    expect((await run()).ok).toBeTrue();
  }
});

test("new jobs, missing project reads, drift and newly participating writers stop admission", async () => {
  const changes: ((f: ReturnType<typeof fixture>) => void)[] = [
    (f) => f.project.localJobs = [peer],
    (f) => f.port.readProject = async () => ({ ok: false, reason: "missing" }),
    (f) => f.project.currentPath = other,
    (f) => f.project.holder = { ...holder, user: "another" },
    (f) => f.project.physicalDirectories = new Map([[cwd, cwd]]),
    (f) => f.claude.installations = [],
    (f) => f.snapshot.coverage = [{ source: own.source, state: "complete" }],
    (f) => { f.project.startDirs = new Map([[sessionKey(peer), cwd]]); f.row.loaded = [f.selection]; },
  ];
  for (const change of changes) {
    const f = fixture();
    f.state.refresh = () => change(f);
    expect((await f.run()).ok, String(change)).toBeFalse();
  }
});

test("an excluded in-project chat still occupies its checkout and prevents rollback", async () => {
  const { snapshot, run, claude } = fixture(cwd);
  const original = structuredClone(snapshot);
  expect((await run()).ok).toBeTrue();
  expect(snapshot).toEqual(original);
  const runner = stubRunner([[["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
    { stdout: "worktree " + cwd + "\0HEAD " + "a".repeat(40) + "\0branch refs/heads/main\0\0" }]]);
  expect(writerSessionRefusal(gitAt(cwd, runner), {
    projectDir: cwd, sources: [own.source, peer.source], own, snapshot, rollback: true,
  })).toBe("drain project sessions before rollback");
  claude.sessions = [];
  expect((await run()).ok).toBeFalse();
});
