import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { CodexInstallationReader } from "../runtime/codex/installation";
import { writerHostReader, type WriterHostDeps } from "../runtime/codex/writer-host";
import { discoverWriterPair, type WriterProjectEvidence, type WriterSourceEvidence } from "../runtime/codex/writer-pair";
import type { RuntimeId, SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { asyncStubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const sources = { claude: CLAUDE_CODE_SOURCE, codex: LOCAL_CODEX };
const id = "spec-driven@spec-driven-marketplace";
const stale = "sha256:" + "0".repeat(64);
const signal = new AbortController().signal;
let cwd: string, other: string, revision: string, version: string;
let roots: Record<RuntimeId, string>;
let tree: Tree;

beforeAll(() => {
  tree = createTree("writer-host-");
  const root = realpathSync(tree.root);
  cwd = join(root, "repo");
  other = join(root, "repo-other");
  mkdirSync(cwd);
  mkdirSync(other);
  roots = { codex: realpathSync(join(import.meta.dir, "../../../..")), claude: join(root, "claude") };
  copyCandidateFiles(roots.claude);
  const assets = inspectCandidate(roots.claude);
  if (!assets.ok) throw Error(assets.reason);
  ({ revision, version } = assets.value);
});
afterAll(() => tree?.cleanup());

function evidence(runtime: RuntimeId) {
  const source = sources[runtime];
  const ref = { source, id: "namesake" };
  const path = runtime === "claude" ? roots.claude : join(roots.codex, "skills/spec-execute/SKILL.md");
  const selection = { kind: runtime === "claude" ? "claude-init" as const : "codex-skill" as const, path, revisionAtLoad: revision };
  const row: WriterSourceEvidence["sessions"][number] = { ref, cwd, loaded: [selection] };
  const reply: Omit<WriterSourceEvidence, "installations"> = { source, cwd, sessions: [row], state: "complete" };
  return { ref, selection, row, reply };
}

function fixture(runtime: RuntimeId = "codex") {
  const records = { claude: evidence("claude"), codex: evidence("codex") };
  const { ref: expectedOwn, selection } = records[runtime];
  const plugin = { id, name: "spec-driven", enabled: true, installed: true, availability: "AVAILABLE",
    disabledReason: null, localVersion: version };
  const canonical = { pluginId: id, name: "spec-driven:spec", enabled: true, path: join(roots.codex, "skills/spec/SKILL.md") };
  const alias = { ...canonical, name: "spec-driven:spec-execute", path: records.codex.selection.path };
  const calls: string[] = [];
  const rpc: CodexInstallationReader = {
    source: { ...LOCAL_CODEX },
    async request(method) {
      calls.push(method);
      const value = method === "plugin/installed"
        ? { marketplaces: [{ name: "spec-driven-marketplace", plugins: [plugin] }], marketplaceLoadErrors: [] }
        : { data: [{ cwd, skills: [canonical, alias], errors: [] }] };
      return { ok: true, value };
    },
  };
  const installation = { id, version, installPath: roots.claude, enabled: true, scope: "user" };
  const runner = asyncStubRunner([[["claude", "plugin", "list", "--json"], { stdout: JSON.stringify([installation]) }]]);
  const deps: WriterHostDeps = {
    expectedOwn, revision, executionPath: selection.path, claude: runner, codex: rpc,
    async readSelections(_, source) { return { ok: true, value: records[source.runtime].reply }; },
  };
  const read = (host: RuntimeId = runtime, cancel = signal) => writerHostReader(deps)(cwd, sources[host], cancel);
  return { records, deps, read, alias, canonical, rpc, calls, runner, plugin };
}

for (const runtime of ["codex", "claude"] as const) {
  test(runtime + " binds the native caller and reads the installed peer even when closed", async () => {
    const { records, read, calls, runner } = fixture(runtime);
    const peer = runtime === "codex" ? "claude" : "codex";
    records[peer].reply.sessions = [];
    for (const host of [runtime, peer] as const) {
      const result = await read(host);
      if (!result.ok) throw Error(result.reason);
      expect(result.value.sessions).toEqual(records[host].reply.sessions);
      const expected = { id, version, enabled: true, root: roots[host], revision };
      expect(result.value.installations).toEqual([expected]);
    }
    expect(calls).toEqual(["plugin/installed", "skills/list"]);
    expect(runner.calls).toEqual([{ argv: ["claude", "plugin", "list", "--json"], cwd }]);
  });

  test(runtime + " cannot infer execution from installed files, another session or a stale load", async () => {
    const { read, records, deps } = fixture(runtime);
    const { reply, row, selection } = records[runtime];
    for (const sessions of [[], [row, row], [{ ...row, cwd: other }], [{ ...row, ref: { ...row.ref, id: "other" } }],
      [records[runtime === "codex" ? "claude" : "codex"].row]]) {
      reply.sessions = sessions;
      expect((await read()).ok).toBeFalse();
    }
    reply.sessions = [row];
    for (const loaded of ["not-participating", [], [selection, selection], [{ ...selection, revisionAtLoad: stale }],
      [{ ...selection, path: "" }], [{ ...selection, path: roots.codex }]] as const) {
      row.loaded = loaded;
      expect((await read()).ok).toBeFalse();
    }
    row.loaded = [selection];
    deps.executionPath = "";
    expect((await read()).ok).toBeFalse();
    deps.executionPath = selection.path;
    deps.revision = stale;
    selection.revisionAtLoad = stale;
    expect((await read()).ok).toBeFalse();
  });
}

test("unavailable native evidence or a disabled selection never falls back to catalog defaults", async () => {
  const { deps, records, read, alias, canonical, plugin } = fixture();
  alias.enabled = false;
  expect((await read()).ok).toBeFalse();
  alias.enabled = true;
  deps.executionPath = canonical.path;
  expect((await read()).ok).toBeFalse();
  records.codex.selection.path = canonical.path;
  expect((await read()).ok).toBeTrue();
  plugin.enabled = false;
  expect((await read()).ok).toBeFalse();
  records.claude.reply.sessions = [];
  deps.claude = asyncStubRunner([]);
  expect((await read("claude")).ok).toBeFalse();
});

test("bad source, project, coverage, cancelled or failed receipt reads stop before installation checks", async () => {
  const { deps, records, calls, read } = fixture();
  const { reply } = records.codex;
  for (const patch of [{ source: CLAUDE_CODE_SOURCE }, { state: "partial" as const }, { cwd: other }]) {
    deps.readSelections = async () => ({ ok: true, value: { ...reply, ...patch } });
    expect((await read()).ok).toBeFalse();
  }
  const reader = writerHostReader(deps);
  expect((await reader(cwd, { ...LOCAL_CODEX, key: "elsewhere" }, signal)).ok).toBeFalse();
  deps.readSelections = async () => { throw Error("sensitive output"); };
  expect(await read()).toEqual({ ok: false, reason: expect.not.stringContaining("sensitive") });
  deps.readSelections = () => new Promise(() => {});
  expect((await read("codex", AbortSignal.timeout(15))).ok).toBeFalse();
  expect((await read("codex", AbortSignal.abort())).ok).toBeFalse();
  expect(calls).toBeEmpty();
});

test("a disabled secondary Codex alias stays unresolved even if a different alias is enabled", async () => {
  const { records: { codex }, alias, read, calls } = fixture("claude");
  alias.enabled = false;
  const reply = await read("codex");
  if (!reply.ok) throw Error(reply.reason);
  expect(reply.value.sessions).toEqual([{ ...codex.row, loaded: [] }]);
  expect(calls).toEqual(["plugin/installed", "skills/list"]);
  alias.enabled = true;
  const verified = await read("codex");
  if (!verified.ok) throw Error(verified.reason);
  expect(verified.value.sessions).toEqual([codex.row]);
  expect(calls).toEqual(["plugin/installed", "skills/list", "plugin/installed", "skills/list"]);
});

function pair() {
  const { deps, records, runner, calls } = fixture();
  const { codex, claude } = records;
  claude.row.cwd = other;
  const snapshot: SessionSnapshot = {
    coverage: [codex, claude].map(({ ref }) => ({ source: ref.source, state: "complete" })),
    sessions: [codex, claude].map(({ row }) => runtimeSession(row.ref, { cwd: row.cwd })),
  };
  const project: WriterProjectEvidence = {
    currentPath: cwd, protectedWorkspaces: [{ path: cwd }], holder: { host: "local", user: "owner" },
    startDirs: new Map(), physicalDirectories: new Map([[cwd, cwd], [other, other]]),
    documents: [], remoteDocuments: [], activeRegistrations: [], localJobs: [],
  };
  const readHost = writerHostReader(deps);
  const run = (refresh = () => {}) => discoverWriterPair(cwd, "codex", {
    readHost,
    async readProject() { return { ok: true, value: project }; },
    async sessions() {
      return { ok: true, value: { own: codex.ref, initial: snapshot, async refreshSessions() {
        refresh();
        return { ok: true, value: snapshot };
      } } };
    },
  });
  return { run, project, claude, runner, calls, snapshot, codex };
}

test("an unresolved job holds both catalogs until a fresh retry verifies participation", async () => {
  const { run, project, claude, runner, calls } = pair();
  project.localJobs = [{ ...claude.ref, id: "missing" }];
  expect((await run()).ok).toBeFalse();
  expect({ cli: runner.calls, rpc: calls }).toEqual({ cli: [], rpc: [] });
  project.localJobs = [];
  expect((await run()).ok).toBeTrue();
  expect(runner.calls).toHaveLength(2);
  expect(calls).toEqual(["plugin/installed", "skills/list", "plugin/installed", "skills/list"]);
});

test("a missing job receipt or unavailable host on refresh prevents both repeat catalog reads", async () => {
  const { run, project, claude, runner, calls } = pair();
  project.localJobs = [claude.ref];
  claude.reply.sessions = [];
  expect((await run()).ok).toBeFalse();
  expect({ cli: runner.calls, rpc: calls }).toEqual({ cli: [], rpc: [] });
  claude.reply.sessions = [claude.row];
  expect((await run(() => { claude.reply.state = "unsupported"; })).ok).toBeFalse();
  expect(runner.calls).toHaveLength(1);
  expect(calls).toEqual(["plugin/installed", "skills/list"]);
  expect((await run()).ok).toBeFalse();
  expect(runner.calls).toHaveLength(1);
  expect(calls).toHaveLength(2);
});

test("verified exclusive coverage holds mixed use while a closed configured peer still needs both catalogs", async () => {
  const { run, claude, codex, snapshot, runner, calls } = pair();
  claude.reply.sessions = [];
  snapshot.sessions = [runtimeSession(codex.ref, { cwd })];
  const own = { source: codex.ref.source, state: "complete" } as const;
  snapshot.coverage = [own, { source: claude.ref.source, state: "verified-absent" }];
  expect((await run()).ok).toBeFalse();
  expect({ cli: runner.calls, rpc: calls }).toEqual({ cli: [], rpc: [] });
  snapshot.coverage = [own, { source: claude.ref.source, state: "complete" }];
  expect((await run()).ok).toBeTrue();
  expect(runner.calls).toHaveLength(2);
  expect(calls).toHaveLength(4);
});

test("only project participation can exempt a stale chat, and a new load is checked on refresh", async () => {
  const { run, project, claude, runner } = pair();
  claude.selection.revisionAtLoad = stale;
  expect((await run()).ok).toBeTrue();
  expect(runner.calls).toHaveLength(2);
  project.localJobs = [claude.ref];
  expect((await run()).ok).toBeFalse();
  expect(runner.calls).toHaveLength(2);
  claude.selection.revisionAtLoad = revision;
  expect((await run()).ok).toBeTrue();
  expect((await run(() => { claude.selection.revisionAtLoad = stale; })).ok).toBeFalse();
  claude.row.loaded = "not-participating";
  expect((await run()).ok).toBeFalse();
  project.localJobs = [];
  project.protectedWorkspaces = [{ path: cwd }, { path: other }];
  expect((await run()).ok).toBeTrue();
  claude.reply.sessions = [];
  expect((await run()).ok).toBeFalse();
});
