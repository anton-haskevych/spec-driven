import { afterAll, beforeAll, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { installedSelection, installedWriterHost, type InstalledSelection, type InstalledSelectionDeps } from "../runtime/codex/installed-selection";
import type { WriterSelectionSession } from "../runtime/codex/writer-selection";
import type { RuntimeId, SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { asyncStubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let cwd: string, revision: string, version: string;
let roots: Record<RuntimeId, string>;
let discover: Record<RuntimeId, typeof installedSelection>;
const marketplace = "spec-driven-marketplace";
const id = "spec-driven@" + marketplace;
const own = { claude: { source: CLAUDE_CODE_SOURCE, id: "namesake" }, codex: { source: LOCAL_CODEX, id: "namesake" } };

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

function proof(runtime: RuntimeId, selectionId: string, pin: string): WriterSelectionSession {
  const ref = own[runtime];
  const assetsAtLoad = { root: roots[runtime], revision: pin, version };
  if (runtime === "claude") {
    const plugin = { source: id, name: "spec-driven", path: roots.claude, version };
    const init = { type: "system", subtype: "init", session_id: ref.id, cwd, uuid: selectionId, plugins: [plugin] };
    return { ref, cwd, active: { kind: "claude-init", uuid: selectionId },
      receipts: [{ kind: "claude-init", ref, cwd, init, assetsAtLoad }] };
  }
  const turn = { id: selectionId, status: "inProgress" };
  const skill = { type: "skill", name: "spec-handoff", path: join(roots.codex, "skills/spec-handoff/SKILL.md") };
  const params = { threadId: ref.id, input: [skill] };
  return { ref, cwd, active: { kind: "codex-skill", turn },
    receipts: [{ kind: "codex-skill", ref, cwd, params, result: { turn }, assetsAtLoad }] };
}

function fixture(runtime: RuntimeId = "codex") {
  const listing = { id, version, installPath: roots.claude, scope: "user", enabled: true };
  const claude = asyncStubRunner([[["claude", "plugin", "list", "--json"], { stdout: JSON.stringify([listing]) }]]);
  const skill = { pluginId: id, name: "spec-driven:spec", enabled: true, path: join(roots.codex, "skills/spec/SKILL.md") };
  const alias = { ...skill, name: "spec-driven:spec-handoff", path: join(roots.codex, "skills/spec-handoff/SKILL.md") };
  const plugin = { id, name: "spec-driven", enabled: true, installed: true, availability: "AVAILABLE",
    disabledReason: null, localVersion: version };
  const initial: SessionSnapshot = {
    coverage: Object.values(own).map(({ source }) => ({ source, state: "complete" })),
    sessions: Object.values(own).map(ref => runtimeSession(ref, { cwd, status: "busy" })),
  };
  const selectionIds = { claude: "init-event", codex: "active-turn" };
  const pins = { claude: revision, codex: revision };
  const reads: RuntimeId[] = [];
  const requests: string[] = [];
  const refresh = { run() {} };
  const input: InstalledSelection = {
    cwd, expectedOwn: own[runtime], revision, executionPath: runtime === "codex" ? alias.path : roots.claude,
    async read(dir, source) {
      reads.push(source.runtime);
      const sessions = [proof(source.runtime, selectionIds[source.runtime], pins[source.runtime])];
      return { ok: true, value: { source, cwd: dir, state: "complete", sessions } };
    },
  };
  const deps: InstalledSelectionDeps = {
    claude, codex: { source: LOCAL_CODEX, async request(method) {
      requests.push(method);
      const value = method === "plugin/installed"
        ? { marketplaces: [{ name: marketplace, plugins: [plugin] }], marketplaceLoadErrors: [] }
        : { data: [{ cwd, errors: [], skills: [skill, alias] }] };
      return { ok: true, value };
    } },
    async sessions() {
      return { ok: true, value: { own: own[runtime], initial, async refreshSessions() {
        refresh.run();
        return { ok: true, value: initial };
      } } };
    },
  };
  const run = (signal?: AbortSignal) => discover[runtime](input, signal, deps);
  return { input, deps, run, claude, alias, reads, requests, selectionIds, pins, refresh };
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
