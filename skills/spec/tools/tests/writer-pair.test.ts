import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { writerHostReader, type WriterHostDeps } from "../runtime/codex/writer-host";
import type { discoverWriterPair, WriterPairPort, WriterSourceEvidence } from "../runtime/codex/writer-pair";
import type { RuntimeId, SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { asyncStubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let cwd: string;
let roots: Record<RuntimeId, string>;
let revision: string;
let version: string;
let discover: Record<RuntimeId, typeof discoverWriterPair>;
const stale = "sha256:" + "0".repeat(64);
const sources = { claude: CLAUDE_CODE_SOURCE, codex: LOCAL_CODEX };

beforeAll(async () => {
  tree = createTree("writer-pair-");
  cwd = realpathSync(tree.root);
  roots = { claude: join(cwd, "local-market/plugin"), codex: join(cwd, "cache/test/spec-driven/candidate") };
  for (const root of Object.values(roots)) copyCandidateFiles(root);
  const assets = inspectCandidate(roots.codex);
  if (!assets.ok) throw Error(assets.reason);
  ({ revision, version } = assets.value);
  async function load(root: string): Promise<typeof discoverWriterPair> {
    const module = await import(join(root, "skills/spec/tools/runtime/codex/writer-pair.ts"));
    return module.discoverWriterPair;
  }
  discover = { claude: await load(roots.claude), codex: await load(roots.codex) };
});
afterAll(() => tree?.cleanup());

function evidence(runtime: RuntimeId) {
  const root = roots[runtime];
  const source = sources[runtime];
  const ref = { source, id: "namesake" };
  const plugin = { id: "spec-driven@test", root, version, enabled: true };
  const selection = runtime === "claude"
    ? { kind: "claude-init" as const, path: root, revisionAtLoad: revision }
    : { kind: "codex-skill" as const, path: join(root, "skills/spec-execute/SKILL.md"), revisionAtLoad: revision };
  const row: WriterSourceEvidence["sessions"][number] = { ref, cwd, loaded: [selection] };
  const host: WriterSourceEvidence = { source, state: "complete", cwd, installations: [plugin], sessions: [row] };
  return { ref, plugin, selection, row, host };
}

function fixture(runtime: RuntimeId = "codex") {
  const hosts = { claude: evidence("claude"), codex: evidence("codex") };
  const own = hosts[runtime].ref;
  const initial: SessionSnapshot = {
    coverage: Object.values(sources).map((source) => ({ source, state: "complete" })),
    sessions: Object.values(hosts).map(({ ref }) => runtimeSession(ref, { cwd })),
  };
  const state = { own, initial, fresh: () => initial, observations: 0 };
  const port: WriterPairPort = {
    async sessions() {
      return { ok: true, value: {
        own: state.own, initial, refreshSessions: async () => ({ ok: true, value: state.fresh() }),
      } };
    },
    async readHost(_cwd, source) {
      state.observations++;
      return { ok: true, value: hosts[source.runtime].host };
    },
  };
  const run = (signal?: AbortSignal) => discover[runtime](cwd, runtime, port, signal);
  return { ...hosts, own, port, initial, state, run };
}

for (const runtime of ["codex", "claude"] as const) {
  test(runtime + " correlates live namesakes by source and discovers both installed packages", async () => {
    const { run, own, state } = fixture(runtime);
    expect(await run()).toEqual({ ok: true, value: { own, runtime, cwd, claudeRoot: roots.claude, codexRoot: roots.codex, revision } });
    expect(state.observations).toBe(4);
  });

  test(runtime + " accepts a closed compatible peer only with verified installation and complete coverage", async () => {
    const f = fixture(runtime);
    const peer = runtime === "codex" ? f.claude : f.codex;
    f.initial.sessions = [runtimeSession(f.own, { cwd })];
    peer.host.sessions = [];
    expect((await f.run()).ok).toBeTrue();
    peer.host.installations = [];
    expect((await f.run()).ok).toBeFalse();
    peer.host.installations = [peer.plugin];
    peer.plugin.version = "0.0.1";
    expect((await f.run()).ok).toBeFalse();
    peer.plugin.version = version;
    f.initial.coverage = [{ source: f.own.source, state: "complete" }];
    expect((await f.run()).ok).toBeFalse();
  });

  test(runtime + " requires affirmative loaded evidence for self and every live participant", async () => {
    const f = fixture(runtime);
    const self = f[runtime];
    const peer = runtime === "codex" ? f.claude : f.codex;
    for (const body of [self, peer]) {
      body.host.sessions = [];
      expect((await f.run()).ok).toBeFalse();
      body.host.sessions = [body.row];
      for (const loaded of [[], [body.selection, body.selection], [{ ...body.selection, revisionAtLoad: stale }]]) {
        body.row.loaded = loaded;
        expect((await f.run()).ok).toBeFalse();
      }
      body.row.loaded = [body.selection];
    }
    peer.row.loaded = "not-participating";
    expect((await f.run()).ok).toBeTrue();
    self.row.loaded = "not-participating";
    expect((await f.run()).ok).toBeFalse();
  });
}

test("catalog ambiguity, disabled plugins and partial or unsupported hosts never bootstrap", async () => {
  const { claude: { host, plugin }, run } = fixture();
  for (const installations of [[plugin, plugin], [{ ...plugin, enabled: false }], [{ ...plugin, id: "spec-driven" }],
    [{ ...plugin, id: "other@test" }], [{ ...plugin, root: roots.codex }]]) {
    host.installations = installations;
    expect((await run()).ok).toBeFalse();
  }
  host.installations = [plugin];
  for (const state of ["partial", "unsupported"] as const) {
    host.state = state;
    expect((await run()).ok).toBeFalse();
  }
});

test("session and project identity must match the initiating source and current live registry", async () => {
  const cases: ((f: ReturnType<typeof fixture>) => void)[] = [
    (f) => f.state.own = f.claude.ref,
    (f) => f.state.own = { ...f.own, id: "different" },
    (f) => f.codex.host.cwd = roots.codex,
    (f) => f.codex.row.cwd = roots.codex,
    (f) => f.codex.row.ref = f.claude.ref,
    (f) => f.codex.host.source = { runtime: "codex", key: "another-daemon" },
    (f) => f.codex.host.sessions = [f.codex.row, f.codex.row],
    (f) => f.initial.sessions = [...f.initial.sessions, runtimeSession(f.own, { cwd })],
    (f) => f.initial.sessions = [runtimeSession(f.own, { cwd, parent: f.own })],
    (f) => f.initial.coverage = [...f.initial.coverage, { source: LOCAL_CODEX, state: "complete" }],
    (f) => f.initial.coverage = [{ source: CLAUDE_CODE_SOURCE, state: "verified-absent" }, { source: LOCAL_CODEX, state: "complete" }],
    (f) => f.initial.sessions = Array.from({ length: 401 }, (_, i) => runtimeSession({ ...f.own, id: String(i) }, { cwd })),
  ];
  for (const change of cases) {
    const f = fixture();
    change(f);
    expect((await f.run()).ok, String(change)).toBeFalse();
  }
});

test("cross-package, symlinked, unrecognized and stale selections fail even with identical disk bytes", async () => {
  const f = fixture();
  const alias = join(cwd, "alias");
  symlinkSync(roots.claude, alias, "dir");
  f.claude.plugin.root = f.claude.selection.path = alias;
  expect((await f.run()).ok).toBeFalse();
  f.claude.plugin.root = f.claude.selection.path = roots.claude;
  for (const path of [join(roots.claude, "skills/spec/SKILL.md"), join(roots.codex, "skills/spec/execute.md")]) {
    f.codex.selection.path = path;
    expect((await f.run()).ok).toBeFalse();
  }
  f.codex.selection.path = join(roots.codex, "skills/spec/SKILL.md");
  f.codex.selection.revisionAtLoad = f.claude.selection.revisionAtLoad = stale;
  expect((await f.run()).ok).toBeFalse();
  f.codex.selection.revisionAtLoad = f.claude.selection.revisionAtLoad = revision;
  expect((await discover.claude(cwd, "codex", f.port)).ok).toBeFalse();
});

test("a late session, source switch, or loss of a participating selection refuses discovery", async () => {
  for (const change of ["session", "source", "selection"]) {
    const f = fixture();
    f.state.fresh = () => {
      if (change === "session") return { ...f.initial, sessions: [] };
      if (change === "source") f.claude.plugin.id = "spec-driven@replacement";
      else f.claude.row.loaded = "not-participating";
      return f.initial;
    };
    expect((await f.run()).ok).toBeFalse();
  }
});

test("matching native versions and paths cannot hide a same-version peer edit during refresh", async () => {
  const f = fixture();
  const file = join(roots.claude, "skills/spec/execute.md");
  const original = readFileSync(file);
  f.state.fresh = () => {
    writeFileSync(file, "different bytes");
    return f.initial;
  };
  try {
    expect((await f.run()).ok).toBeFalse();
  } finally {
    writeFileSync(file, original);
  }
});

test("read errors, lost identity, and an unresponsive reader refuse without retrying", async () => {
  const f = fixture();
  f.port.readHost = async () => { throw Error("unavailable"); };
  expect((await f.run()).ok).toBeFalse();
  f.port.readHost = () => new Promise(() => {});
  expect((await f.run(AbortSignal.timeout(20))).ok).toBeFalse();
  f.port.sessions = async () => ({ ok: false, reason: "unbound" });
  expect((await f.run()).ok).toBeFalse();
});

test("prepared reads cannot run after cancellation or be replayed after a failed catalog check", async () => {
  const f = fixture();
  const runner = asyncStubRunner([]);
  const rpc: string[] = [];
  const deps: WriterHostDeps = {
    expectedOwn: f.own, revision, executionPath: f.codex.selection.path, claude: runner,
    codex: { source: LOCAL_CODEX, async request(method) {
      rpc.push(method);
      return { ok: false, reason: "unavailable" };
    } },
    async readSelections(_, source) { return { ok: true, value: f[source.runtime].host }; },
  };
  const { prepareHost } = writerHostReader(deps);
  for (const source of Object.values(sources)) {
    const cancel = new AbortController();
    const held = await prepareHost(cwd, source, cancel.signal);
    if (!held.ok) throw Error(held.reason);
    cancel.abort();
    expect((await held.value.readInstallation()).ok).toBeFalse();
  }
  expect({ cli: runner.calls, rpc }).toEqual({ cli: [], rpc: [] });
  for (const source of Object.values(sources)) {
    const ready = await prepareHost(cwd, source, new AbortController().signal);
    if (!ready.ok) throw Error(ready.reason);
    expect((await ready.value.readInstallation()).ok).toBeFalse();
    expect((await ready.value.readInstallation()).ok).toBeFalse();
  }
  expect(runner.calls).toHaveLength(1);
  expect(rpc).toEqual(["plugin/installed"]);
  deps.codex.source = { ...LOCAL_CODEX, key: "another-daemon" };
  expect((await prepareHost(cwd, CLAUDE_CODE_SOURCE, new AbortController().signal)).ok).toBeFalse();
});
