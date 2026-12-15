import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { preparedReader } from "../runtime/codex/writer-host";
import { discoverProjectWriterPair, discoverWriterPair, type ProjectWriterPort, type WriterPairPort,
  type WriterProjectEvidence, type WriterSourceEvidence } from "../runtime/codex/writer-pair";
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
  return { run: () => discoverWriterPair(cwd, "codex", port), port, snapshot, project, row, selection, claude, codex, state };
}

function stagedFixture() {
  const f = fixture();
  const { port, project, snapshot, state } = f;
  const calls: string[] = [];
  const staged: ProjectWriterPort = {
    async sessions() {
      calls.push("sessions");
      return { ok: true, value: { own, initial: snapshot, async refreshSessions() {
        state.refresh();
        return { ok: true, value: snapshot };
      } } };
    },
    async readProject() {
      calls.push("project");
      return { ok: true, value: project };
    },
    async prepareHost(dir, source, signal) {
      calls.push("prepare " + source.runtime);
      const selections = structuredClone(f[source.runtime]);
      return { ok: true, value: {
        own, selections, async readInstallation() {
          calls.push("install " + source.runtime);
          return port.readHost(dir, source, signal);
        },
      } };
    },
  };
  const run = (signal?: AbortSignal) => discoverProjectWriterPair(cwd, "codex", staged, signal);
  return { ...f, run, calls, staged };
}

test("the project entry refuses a forwarding wrapper without preparation or a failed inventory", async () => {
  const { staged, calls, run, port } = stagedFixture();
  staged.readProject = async () => ({ ok: false, reason: "inventory unavailable" });
  expect((await run()).ok).toBeFalse();
  expect(calls).toEqual(["sessions"]);
  const forwarded: WriterPairPort["readHost"] = (...args) => port.readHost(...args);
  Object.assign(staged, { readHost: forwarded });
  Reflect.deleteProperty(staged, "prepareHost");
  expect((await run()).ok).toBeFalse();
  expect(calls).toEqual(["sessions"]);
});

test("a newly required writer during catalog checks invalidates even a compatible installation", async () => {
  const { run, port, row, selection, project, calls, staged } = stagedFixture();
  row.loaded = [selection];
  const read = port.readHost;
  port.readHost = (...args) => {
    project.localJobs = [peer];
    return read(...args);
  };
  expect((await run()).ok).toBeFalse();
  expect(calls).toEqual(["sessions", "project", "prepare claude", "prepare codex", "install claude", "install codex", "project"]);
  expect((await run()).ok).toBeTrue();
  const changed = await discoverWriterPair(cwd, "codex", {
    sessions: staged.sessions, readProject: staged.readProject, readHost: preparedReader(staged.prepareHost),
    inspectCandidate: () => ({ ok: false, reason: "package changed after catalog refresh" }),
  });
  expect(changed.ok).toBeFalse();
});

test("cancellation during receipt collection cannot schedule late catalog work or poison a retry", async () => {
  const { staged, run, calls } = stagedFixture();
  const cancel = new AbortController();
  const pending = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  const prepare = staged.prepareHost;
  staged.prepareHost = async (...args) => {
    const result = await prepare(...args);
    if (args[1].runtime === "claude") {
      started.resolve();
      await pending.promise;
      finished.resolve();
    }
    return result;
  };
  const result = run(cancel.signal);
  await started.promise;
  cancel.abort();
  expect((await result).ok).toBeFalse();
  pending.resolve();
  await finished.promise;
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(calls.filter(call => call.startsWith("install"))).toBeEmpty();
  expect((await run()).ok).toBeTrue();
  expect(calls.filter(call => call.startsWith("install"))).toHaveLength(4);
});

test("unavailable or verified absent peer evidence holds on refresh, retry and rollback", async () => {
  for (const state of ["unavailable", "verified-absent"] as const) {
    const f = stagedFixture();
    const hold = () => {
      f.snapshot.sessions = [runtimeSession(own, { cwd })];
      f.claude.sessions = [];
      f.snapshot.coverage = [{ source: own.source, state: "complete" }, { source: peer.source, state, reason: "held" }];
    };
    f.state.refresh = hold;
    expect((await f.run()).ok).toBeFalse();
    expect(f.calls.filter(call => call.startsWith("install"))).toHaveLength(2);
    f.calls.length = 0;
    expect((await f.run()).ok).toBeFalse();
    expect(f.calls).toEqual(["sessions"]);
    const runner = stubRunner([]);
    expect(writerSessionRefusal(gitAt(cwd, runner), {
      projectDir: cwd, sources: [own.source, peer.source], own, snapshot: f.snapshot, rollback: true,
    })).toBe("complete writer coverage required");
    expect(runner.calls).toBeEmpty();
  }
});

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
