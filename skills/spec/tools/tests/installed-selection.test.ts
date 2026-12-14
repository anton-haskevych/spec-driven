import { cleanupWriters } from "../runtime/codex/paired-cleanup";
import { leasedWriterHosts } from "../runtime/codex/paired-operations-scope";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { installedSelection, installedWriterHost } from "../runtime/codex/installed-selection";
import type { RuntimeId } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { claimDocument } from "./runtime-claim-factories";
import { installedFixture, own } from "./installed-writer-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let cwd: string, revision: string, version: string;
let roots: Record<RuntimeId, string>;
let discover: Record<RuntimeId, typeof installedSelection>;

beforeAll(async () => {
  tree = createTree("installed-selection-");
  cwd = realpathSync(tree.root);
  roots = { claude: join(cwd, "claude-package"), codex: realpathSync(join(import.meta.dir, "../../../..")) };
  copyCandidateFiles(roots.claude);
  const inspected = inspectCandidate(roots.claude);
  if (!inspected.ok) throw Error(inspected.reason);
  ({ revision, version } = inspected.value);
  const installed = await import(join(roots.claude, "skills/spec/tools/runtime/codex/installed-selection.ts"));
  discover = { claude: installed.installedSelection, codex: installedSelection };
});
afterAll(() => tree?.cleanup());

function fixture(runtime: RuntimeId = "codex") {
  return installedFixture({ cwd, roots, version, revision }, runtime, discover[runtime]);
}

for (const runtime of ["claude", "codex"] as const) {
  test(runtime + " verifies both catalogs twice and returns only the active caller's selection ID", async () => {
    const { run, claude, reads, requests, selectionIds } = fixture(runtime);
    expect(await run()).toEqual({ ok: true, value: {
      cwd, runtime, revision, own: own[runtime], codexRoot: roots.codex, claudeRoot: roots.claude, selectionId: selectionIds[runtime],
    } });
    expect(reads.sort()).toEqual(["claude", "claude", "codex", "codex"]);
    expect(requests).toEqual(["plugin/installed", "skills/list", "plugin/installed", "skills/list"]);
    expect(claude.calls).toEqual(Array(2).fill({ argv: ["claude", "plugin", "list", "--json"], cwd }));
  });

  test(runtime + " refuses switched activity, stale peer bytes and alias disablement during the second read", async () => {
    for (const change of ["activity", "pin", "disabled"]) {
      const f = fixture(runtime);
      f.refresh.run = () => {
        if (change === "activity") f.selectionIds[runtime] = "replacement";
        if (change === "pin") f.pins[runtime === "claude" ? "codex" : "claude"] = "sha256:" + "0".repeat(64);
        if (change === "disabled") f.alias.enabled = false;
      };
      expect((await f.run()).ok).toBeFalse();
    }
  });
}

test("a caller mismatch or cancellation stops before supervisor or catalog lookup", async () => {
  const { run, input, reads, requests, claude } = fixture();
  expect((await run(AbortSignal.abort())).ok).toBeFalse();
  input.expectedOwn = { source: LOCAL_CODEX, id: "another" };
  expect((await run()).ok).toBeFalse();
  expect(reads).toBeEmpty();
  expect(requests).toBeEmpty();
  expect(claude.calls).toBeEmpty();
});

test("the per-operation host reader pins the caller and never accepts a different checkout or absent receipt", async () => {
  const { input, deps, reads, alias } = fixture();
  const read = installedWriterHost(input, deps);
  const signal = new AbortController().signal;
  expect((await read(roots.claude, LOCAL_CODEX, signal)).ok).toBeFalse();
  expect(reads).toBeEmpty();
  input.executionPath = roots.claude;
  const result = await read(cwd, LOCAL_CODEX, signal);
  if (!result.ok) throw Error(result.reason);
  expect(result.value.sessions[0]?.loaded).toMatchObject([{ path: alias.path, revisionAtLoad: revision }]);
  input.executionPath = alias.path;
  input.read = async (dir, source) => ({ ok: true, value: { cwd: dir, source, state: "complete", sessions: [] } });
  expect((await installedWriterHost(input, deps)(cwd, LOCAL_CODEX, signal)).ok).toBeFalse();
});

test("a missing required job holds both installed forwards before receipts, then a fresh retry checks both rounds", async () => {
  const f = fixture();
  f.project.localJobs = [{ source: CLAUDE_CODE_SOURCE, id: "missing" }];
  const ok = (await f.run()).ok;
  expect({ ok, cli: f.claude.calls.length, rpc: f.requests, receipts: f.reads }).toEqual({
    ok: false, cli: 0, rpc: [], receipts: [],
  });
  expect(f.inventory).toHaveLength(1);
  f.project.localJobs = [];
  expect((await f.run()).ok).toBeTrue();
  expect(f.claude.calls).toHaveLength(2);
  expect(f.requests).toEqual(["plugin/installed", "skills/list", "plugin/installed", "skills/list"]);
  expect(f.inventory).toHaveLength(5);
});

test("an injected roster alone cannot authorize catalog discovery", async () => {
  const f = fixture();
  delete f.deps.readProject;
  expect((await f.run()).ok).toBeFalse();
  expect([f.reads, f.claude.calls, f.requests]).toEqual([[], [], []]);
});

for (const state of ["verified-absent", "unavailable"] as const) {
  test(state + " peer holds installed refresh and retry with no new lookup", async () => {
    const f = fixture();
    f.refresh.run = () => {
      f.initial.sessions = f.initial.sessions.filter(row => row.ref.source.runtime === "codex");
      f.initial.coverage = [{ source: LOCAL_CODEX, state: "complete" }, { source: CLAUDE_CODE_SOURCE, state, reason: "held" }];
    };
    expect((await f.run()).ok).toBeFalse();
    expect((await f.run()).ok).toBeFalse();
    expect(f.claude.calls).toHaveLength(1);
    expect(f.requests).toHaveLength(2);
    expect(f.reads).toHaveLength(2);
  });
}

test("the late inventory still sees claims arriving inside the first lookup", async () => {
  const f = fixture();
  const run = f.claude.run.bind(f.claude);
  f.claude.run = (...args) => {
    f.project.documents = [claimDocument({ ref: { id: "late", source: { runtime: "codex", key: "unbound" } } })];
    return run(...args);
  };
  expect((await f.run()).ok).toBeFalse();
  expect(f.inventory).toHaveLength(2);
  expect(f.claude.calls).toHaveLength(1);
  expect(f.requests).toHaveLength(2);
});

test("a late receipt after cancellation cannot open either configured catalog", async () => {
  const f = fixture();
  const cancel = new AbortController();
  const ready = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<void>();
  const done = Promise.withResolvers<void>();
  const read = f.input.read;
  f.input.read = async (...args) => {
    const result = await read(...args);
    if (args[1].runtime === "codex") {
      ready.resolve();
      await pending.promise;
      done.resolve();
    }
    return result;
  };
  const operation = f.run(cancel.signal);
  await ready.promise;
  cancel.abort();
  expect((await operation).ok).toBeFalse();
  pending.resolve();
  await done.promise;
  await new Promise<void>(resolve => setImmediate(resolve));
  expect([f.claude.calls, f.requests]).toEqual([[], []]);
});

test("cleanup approval is deferred with installation and pinned across refresh", async () => {
  const f = fixture();
  const head = "a".repeat(40);
  const scope = {
    cwd, own: own.codex, runtime: "codex", holder: f.project.holder, common: join(cwd, ".git"), revision,
    codexRoot: roots.codex, operation: { action: "prune", generation: "one", head, path: "/tree", branch: "work",
      base: { url: "fixture", branch: "main", head }, evidence: "merged" },
  } as const;
  const context = { ...scope, selectionId: f.selectionIds.codex, executionPath: f.input.executionPath };
  let approvals = 0;
  const approval = { ...context, claudeRoot: roots.claude };
  const cleanup = cleanupWriters(installedWriterHost(f.input, f.deps), context, async () => {
    approvals++;
    return { ok: true, value: approval };
  });
  const refresh = () => leasedWriterHosts(cleanup.readHost, { cwd, own: own.codex, snapshot: f.initial }, () => f.project);
  const coverage = f.initial.coverage;
  const sessions = f.initial.sessions;
  f.initial.sessions = sessions.filter(row => row.ref.source.runtime === "codex");
  for (const state of ["verified-absent", "unavailable"] as const) {
    f.initial.coverage = [{ source: LOCAL_CODEX, state: "complete" }, { source: CLAUDE_CODE_SOURCE, state, reason: "held" }];
    expect(await refresh()).toBeUndefined();
  }
  f.initial.coverage = coverage;
  f.initial.sessions = sessions;
  f.project.localJobs = [{ source: CLAUDE_CODE_SOURCE, id: "lost" }];
  expect(await refresh()).toBeUndefined();
  expect([approvals, f.reads, f.requests, f.claude.calls]).toEqual([0, [], [], []]);
  f.project.localJobs = [];
  expect((await refresh())?.hosts).toHaveLength(2);
  expect(await cleanup.authorize?.({ ...scope, claudeRoot: roots.claude })).toEqual({ ok: true, value: true });
  approval.selectionId = "new";
  expect(await refresh()).toBeUndefined();
  expect([approvals, f.requests.length, f.claude.calls.length]).toEqual([2, 4, 2]);
});

test("a replacement selection cannot spend a second catalog round", async () => {
  const f = fixture();
  f.refresh.run = () => { f.selectionIds.codex = "replacement"; };
  expect((await f.run()).ok).toBeFalse();
  expect(f.claude.calls).toHaveLength(1);
  expect(f.requests).toEqual(["plugin/installed", "skills/list"]);
});
