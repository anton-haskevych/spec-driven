import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAIM_REFS } from "../claims/remote-payload";
import { RECORD_REF } from "../record/layout";
import { inspectCandidate } from "../runtime/codex/candidate";
import { cycleReaders } from "../runtime/codex/cycle-readers";
import { runInstalledRestart } from "../runtime/codex/installed-restart";
import { installedSelection, pinnedWriterHost } from "../runtime/codex/installed-selection";
import { recoveryWriters } from "../runtime/codex/native-claim-recovery";
import { bindWriterOperation, type PairedOperationsPort } from "../runtime/codex/paired-operations";
import { initialWriterProject } from "../runtime/codex/writer-project";
import { sessionKey } from "../runtime/identity";
import type { SessionSnapshot } from "../runtime/sessions";
import { claimPath, observations } from "./claims-managed-fixture";
import { installedFixture, own } from "./installed-writer-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree, cwd: string, common: string, version: string, revision: string;
const codexRoot = realpathSync(join(import.meta.dir, "../../../.."));
let claudeRoot: string;
const head = "a".repeat(40);
const caller = own.codex;
const target = { spec: "alpha", phase: "1", branch: "main", defaultBranch: "main", head, docs: "branch" } as const;
const denied = { ok: false, reason: "held" } as const;
const restart = { action: "activate", restarted: true } as const;

beforeAll(() => {
  tree = createTree("writer-forwarding-");
  cwd = realpathSync(tree.root);
  common = join(cwd, ".git");
  mkdirSync(join(common, "spec-board/prune"), { recursive: true });
  claudeRoot = join(cwd, "peer");
  copyCandidateFiles(claudeRoot);
  const inspected = inspectCandidate(claudeRoot);
  if (!inspected.ok) throw Error(inspected.reason);
  ({ version, revision } = inspected.value);
});
afterAll(() => tree.cleanup());

function fixture() {
  const refs = ["git", "ls-remote", "--refs", "origin"];
  const claims = CLAIM_REFS + "/*";
  const runner = stubRunner([
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
      { stdout: "worktree " + cwd + "\0HEAD " + head + "\0branch refs/heads/main\0\0" }],
    [["git", "remote", "get-url"], { stdout: "https://example.test/project\n" }],
    [["git", "remote"], { stdout: "origin\n" }], [["git", "config", "--name-only"], { code: 1 }],
    [[...refs, claims, RECORD_REF], {}], [[...refs, claims], {}], [[...refs, RECORD_REF], {}],
  ]);
  const roots = { claude: claudeRoot, codex: codexRoot };
  const f = installedFixture({ cwd, roots, version, revision }, "codex", installedSelection);
  const { initial, project: { holder, startDirs } } = f;
  const claudeProcesses = new Map([[sessionKey(own.claude), { pid: 7, procStart: "then" }]]);
  const workspace = { snapshot: initial, startDirs, claudeProcesses };
  const readers = {
    own: caller, holder, common, initial, initialStartDirs: startDirs, initialClaudeProcesses: claudeProcesses,
    async refreshWorkspace() { return { ok: true, value: workspace } as const; },
    async refreshSessions() { return { ok: true, value: initial } as const; },
    async read(): Promise<never> { throw Error("unexpected board read"); },
  };
  const host = pinnedWriterHost(f.input, f.deps);
  const selection = { cwd, own: caller, revision, runtime: "codex", claudeRoot, codexRoot, selectionId: f.selectionIds.codex } as const;
  const bind = () => bindWriterOperation({ cwd, revision, runtime: "codex", expectedOwn: caller, operation: restart }, host, readers, runner);
  const counts = () => [f.reads.length, f.claude.calls.length, f.requests.length];
  return { ...f, readers, workspace, runner, selection, host, bind, counts };
}

function hold(snapshot: SessionSnapshot, state: "unavailable" | "verified-absent") {
  snapshot.sessions = snapshot.sessions.filter(row => row.ref.source.runtime === "codex");
  snapshot.coverage = [{ source: caller.source, state: "complete" }, { source: own.claude.source, state, reason: "hold" }];
}

test("restart requires explicit confirmation before the writer bootstrap", async () => {
  const f = fixture();
  let approvals = 0;
  const input = { ...f.input, restarted: false, async readApproval() { approvals++; return denied; } };
  expect((await runInstalledRestart(input, f.deps)).ok).toBeFalse();
  expect([approvals, ...f.counts()]).toEqual([0, 0, 0, 0]);
});

test("a pending prune blocks bootstrap and binding, and a late prune holds a previously pinned operation", async () => {
  const f = fixture();
  const marker = join(common, "spec-board/prune/pending");
  writeFileSync(marker, "pending");
  try {
    expect((await initialWriterProject(cwd, f.readers, f.runner)).ok).toBeFalse();
    expect((await f.bind()).ok).toBeFalse();
    expect(f.counts()).toEqual([0, 0, 0]);
    rmSync(marker);
    const bound = await f.bind();
    if (!bound.ok) throw Error(bound.reason);
    expect(f.counts()).toEqual([4, 2, 4]);
    const locked = await bound.readers(cwd, "codex");
    if (!locked.ok) throw Error(locked.reason);
    expect(f.counts()).toEqual([6, 3, 6]);
    writeFileSync(marker, "late");
    expect((await locked.value.refreshSessions()).ok).toBeFalse();
    expect(f.counts()).toEqual([6, 3, 6]);
    rmSync(marker);
    expect((await locked.value.refreshSessions()).ok).toBeTrue();
    expect(f.counts()).toEqual([8, 4, 8]);
  } finally { rmSync(marker, { force: true }); }
});

for (const state of ["verified-absent", "unavailable"] as const) {
  test(state + " holds native claim recovery and retry without a new receipt or catalog read", async () => {
    const f = fixture();
    const data = { ...f.workspace, documents: [], remoteDocuments: [], sessionDocs: [] };
    let held = true;
    const check = recoveryWriters({ ...f.selection, common }, f.host, () => held ? denied : { ok: true, value: true }, f.runner);
    const run = () => check(data, f.project, { action: "take", spec: "alpha", phase: "1" });
    expect(await run()).toBeFalse();
    expect(f.counts()).toEqual([0, 0, 0]);
    held = false;
    expect(await run()).toBeTrue();
    hold(f.initial, state);
    expect(await run()).toBeFalse();
    expect(await run()).toBeFalse();
    expect(f.counts()).toEqual([2, 1, 2]);
  });

  test(state + " holds operation and cycle refresh before current-turn or catalog reads", async () => {
    const f = fixture();
    const binding = { selection: f.selection, holder: f.project.holder, common,
      request: { target, executionPath: f.input.executionPath, action: "execute" } as const };
    let checks = 0;
    const cycle = cycleReaders(binding, { readHost: f.host.readHost, runner: f.runner,
      native: async () => ({ ok: true, value: f.readers }), async current() { checks++; return true; } });
    const opened = await cycle(cwd, "codex");
    if (!opened.ok) throw Error(opened.reason);
    const bound = await f.bind();
    if (!bound.ok) throw Error(bound.reason);
    hold(f.initial, state);
    expect((await opened.value.refreshSessions()).ok).toBeFalse();
    expect((await bound.readers(cwd, "codex")).ok).toBeFalse();
    expect((await f.bind()).ok).toBeFalse();
    expect([checks, ...f.counts()]).toEqual([1, 6, 3, 6]);
  });
}

test("a rejected catalog does not consume the locked take before retry", async () => {
  const f = fixture();
  const binding = { selection: f.selection, holder: f.project.holder, common,
    request: { target, executionPath: f.input.executionPath, action: "execute" } as const };
  const board = observations(cwd, caller);
  board.remoteDocuments = [];
  const readers = { ...f.readers, async read() {
    return { ok: true, value: { ...board, ...f.workspace } } as const;
  } };
  const cycle = cycleReaders(binding, { readHost: f.host.readHost, runner: f.runner,
    native: async () => ({ ok: true, value: readers }), current: async () => true });
  const opened = await cycle(cwd, "codex");
  if (!opened.ok) throw Error(opened.reason);
  expect((await opened.value.read()).ok).toBeTrue();
  const lock = join(cwd, claimPath + ".lock");
  mkdirSync(join(common, "spec-board/claims"), { recursive: true });
  writeFileSync(lock, "held", { flag: "wx" });
  try {
    const document = claimDocument({ ref: caller, branch: target.branch, workspace: cwd });
    board.remoteDocuments = [{ holder: f.project.holder, sha: head, document }];
    f.alias.enabled = false;
    expect((await opened.value.read()).ok).toBeFalse();
    f.alias.enabled = true;
    expect((await opened.value.read()).ok).toBeTrue();
    expect(f.counts()).toEqual([8, 4, 8]);
  } finally { rmSync(lock); }
});

test("leased atomic reads keep a newly represented idle chat in the occupancy snapshot", async () => {
  const f = fixture();
  const extra = { source: caller.source, id: "outside" };
  const initial = f.initial.sessions;
  let resumed = false;
  const port: PairedOperationsPort = { async readHost(dir, source, signal) {
    const result = await f.host.readHost(dir, source, signal);
    if (result.ok && resumed && source.runtime === "codex") {
      f.initial.sessions = [...initial, runtimeSession(extra, { cwd })];
      result.value.sessions = [...result.value.sessions, { ref: extra, cwd, loaded: "not-participating" }];
    }
    return result;
  } };
  const request = { cwd, revision, runtime: "codex", expectedOwn: caller, operation: restart } as const;
  const bound = await bindWriterOperation(request, port, f.readers, f.runner);
  if (!bound.ok) throw Error(bound.reason);
  resumed = true;
  const fresh = await bound.readers(cwd, "codex");
  if (!fresh.ok) throw Error(fresh.reason);
  expect(fresh.value.initial.sessions.map(row => row.ref)).toContainEqual(extra);
  expect(f.counts()).toEqual([6, 3, 6]);
});

test("a new local job inside a leased catalog read invalidates the pin before returning", async () => {
  const f = fixture();
  const bound = await f.bind();
  if (!bound.ok) throw Error(bound.reason);
  const marker = join(common, "spec-board/prune/pending");
  const run = f.claude.run.bind(f.claude);
  f.claude.run = (...args) => {
    writeFileSync(marker, "late", { flag: "wx" });
    return run(...args);
  };
  try {
    expect((await bound.readers(cwd, "codex")).ok).toBeFalse();
    expect((await bound.readers(cwd, "codex")).ok).toBeFalse();
    expect(f.counts()).toEqual([6, 3, 6]);
  } finally { rmSync(marker, { force: true }); }
});
