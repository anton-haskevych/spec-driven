import { expect } from "bun:test";
import { cpSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import type { CandidateAssets } from "../runtime/codex/candidate";
import type { runDrainedTransition } from "../runtime/codex/drained-transition";
import type { InstalledSelection, InstalledSelectionDeps } from "../runtime/codex/installed-selection";
import type { managedReaders } from "../runtime/codex/managed";
import { legacyWriterRefusal } from "../runtime/legacy-writer";
import type { SessionSnapshot } from "../runtime/sessions";
import type { DrainedApproval, DrainedRequest } from "../runtime/writer-drained";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { landed } from "./record-port-contract";
import { sessionDoc } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";
import { asyncStubRunner } from "./stub-runner";

export async function checkDrained(repo: WorkingCopy, legacy: TestRepo, home: string, assets: CandidateAssets, runner: Runner) {
  const cwd = realpathSync(repo.dir);
  const common = join(cwd, ".git");
  const state = join(common, "spec-board");
  const file = join(state, "writer-floor.json");
  const lock = join(state, "workspace.lock");
  const git = gitAt(cwd, runner);
  const origin = claimOriginKey(git);
  if (!origin.ok || !origin.value) throw Error("missing origin");
  const originKey = origin.value;
  const generation = crypto.randomUUID();
  const operation = { action: "rebind", generation, originKey } as const;
  const own = { source: LOCAL_CODEX, id: "initiator" };
  const sources = [CLAUDE_CODE_SOURCE, LOCAL_CODEX];
  const holder = { host: hostname(), user: "spec-tests" };
  const { root, version, revision } = assets;
  const run: typeof runDrainedTransition = (await import(join(root, "skills/spec/tools/runtime/codex/drained-transition.ts"))).runDrainedTransition;
  const claudeRoot = join(home, "claude");
  cpSync(root, claudeRoot, { recursive: true });
  const previous = sources.map(source => ({ source, candidate: {
    root: join(home, "evicted-" + source.runtime), version: "2.70.0", revision: "sha256:" + "a".repeat(64),
  } }));
  const floor = JSON.stringify({ schemaVersion: 1, generation, installations: previous, originKey });
  repo.write(".git/spec-board/writer-floor.json", floor);
  const executionPath = join(root, "skills/spec/SKILL.md");
  const marketplace = "spec-driven-marketplace";
  const id = "spec-driven@" + marketplace;
  const plugin = { id, name: "spec-driven", installed: true, enabled: true, availability: "AVAILABLE",
    disabledReason: null, localVersion: version };
  const skill = { name: "spec-driven:spec", path: executionPath, enabled: true, pluginId: id };
  const listing = { id, version, scope: "user", enabled: true, installPath: claudeRoot };
  const initial: SessionSnapshot = {
    coverage: sources.map(source => ({ source, state: "complete" })),
    sessions: [runtimeSession(own, { cwd, status: "busy" })],
  };
  const startDirs = new Map<string, string>();
  let turnId = "current";
  const selection: InstalledSelection = {
    cwd, expectedOwn: own, revision, executionPath,
    async read(dir, source) {
      const observed = { threadId: own.id, cwd: dir, turnId, messageId: "input", skill: { type: "skill", name: skill.name, path: executionPath } };
      const active = { kind: "codex-skill", turn: { id: turnId, status: "inProgress" } } as const;
      const receipt = { kind: active.kind, ref: own, cwd, assetsAtLoad: assets, observed };
      return { ok: true, value: { cwd, source, state: "complete", sessions: source.runtime === "claude" ? []
        : [{ ref: own, cwd, active, receipts: [receipt] }] } };
    },
  };
  const catalogs: InstalledSelectionDeps = {
    claude: asyncStubRunner([[["claude", "plugin", "list", "--json"], { stdout: JSON.stringify([listing]) }]]),
    codex: { source: LOCAL_CODEX, async request(method) {
      return { ok: true, value: method === "plugin/installed"
        ? { marketplaces: [{ name: marketplace, plugins: [plugin] }], marketplaceLoadErrors: [] }
        : { data: [{ cwd, skills: [skill], errors: [] }] } };
    } },
    async readProject() {
      return { ok: true, value: { currentPath: cwd, holder, protectedWorkspaces: [{ path: cwd }],
        physicalDirectories: new Map([[cwd, cwd]]), startDirs, localJobs: [], documents: [], remoteDocuments: [], activeRegistrations: [] } };
    },
    async sessions() { return { ok: true, value: { own, initial, async refreshSessions() { return { ok: true, value: initial }; } } }; },
  };
  let locked = 0;
  let during = () => {};
  const readers: typeof managedReaders = async () => ({ ok: true, value: {
    common, holder, own, initial, initialStartDirs: startDirs, initialClaudeProcesses: new Map(),
    async refreshSessions() { return { ok: true, value: initial }; },
    async read() { throw Error("no board writes"); },
    async refreshWorkspace() {
      if (existsSync(lock) && ++locked === 2) during();
      return { ok: true, value: { snapshot: initial, startDirs, claudeProcesses: new Map() } };
    },
  } });
  const granted: DrainedApproval[] = [];
  const authorize = async (scope: DrainedApproval) => { granted.push(scope); return { ok: true, value: true } as const; };
  const invoke = (request: DrainedRequest = operation, approve: Parameters<typeof run>[2] = authorize) => {
    locked = 0;
    return run(selection, request, approve, { runner, readers, catalogs: () => catalogs });
  };
  const preserved = () => {
    expect(readFileSync(file, "utf8")).toBe(floor);
    expect(existsSync(lock)).toBeFalse();
  };
  const refused = async (request: DrainedRequest = operation) => {
    expect((await invoke(request)).ok).toBeFalse();
    preserved();
  };

  expect(legacyWriterRefusal(cwd, runner)).toBeDefined();
  await refused({ ...operation, originKey: "0".repeat(64) });
  await refused({ ...operation, generation: crypto.randomUUID() });
  writeFileSync(file, floor.replace('"schemaVersion":1', '"schemaVersion":2'));
  expect((await invoke()).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toContain('"schemaVersion":2');
  writeFileSync(file, floor);
  expect((await invoke(operation, async () => ({ ok: false, reason: "declined" }))).ok).toBeFalse();
  expect((await invoke(operation, async scope => { scope.operation.action = "rollback"; return { ok: true, value: true }; })).ok).toBeFalse();
  await refused();
  repo.commitAll("local work");
  await refused();
  repo.git("push", "-q", "origin", "main");
  const main = repo.git("rev-parse", "HEAD");
  const tracked = repo.git("ls-files").split("\n")[0]!;
  repo.git("update-index", "--assume-unchanged", tracked);
  await refused();
  repo.git("update-index", "--no-assume-unchanged", tracked);
  for (const item of ["claims/unknown.json", "outbox/1.json", "entry-incomplete.json", "crew/reservations.json", "page/server.pid"]) {
    repo.write(".git/spec-board/" + item, "keep");
    await refused();
    expect(readFileSync(join(state, item), "utf8")).toBe("keep");
    rmSync(join(state, item));
  }
  const other = runtimeSession({ source: CLAUDE_CODE_SOURCE, id: "late" }, { cwd });
  during = () => { initial.sessions = [...initial.sessions, other]; };
  await refused();
  expect(locked).toBe(2);
  initial.sessions = initial.sessions.slice(0, 1);
  during = () => {};
  const changedTurn = async (scope: DrainedApproval) => { turnId = "different"; return authorize(scope); };
  expect((await invoke(operation, changedTurn)).ok).toBeFalse();
  preserved();
  turnId = "current";
  const otherFloor = floor.replace(generation, crypto.randomUUID());
  during = () => writeFileSync(file, otherFloor);
  expect((await invoke()).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(otherFloor);
  during = () => {};
  writeFileSync(file, floor);
  const port = gitRecordPort(git);
  if (!port) throw Error("no record");
  const registration = sessionDoc({ ref: other.ref, host: holder.host });
  const remote = (...args: string[]) => repo.git("--git-dir", legacy.origin, ...args);
  const claim = "refs/spec-claims/alpha/1";
  remote("update-ref", claim, main);
  await refused();
  expect(remote("rev-parse", claim)).toBe(main);
  remote("update-ref", "-d", claim, main);
  const record = landed(port, { kind: "absent" }, [{ path: sessionDocPath(other.ref), text: JSON.stringify(registration) }]);
  await refused();
  expect(remote("rev-parse", RECORD_REF)).toBe(record);
  remote("update-ref", "-d", RECORD_REF, record);
  legacy.git("switch", "-c", "other");
  legacy.commitAll("unrelated work in another clone");
  legacy.git("push", "-q", "origin", "other");
  const before = remote("show-ref");
  const rebound = await invoke();
  if (!rebound.ok || typeof rebound.value !== "string") throw Error(rebound.ok ? "missing generation" : rebound.reason);
  expect(rebound.value).not.toBe(generation);
  const installed = sources.map(source => ({ source, candidate: { root: source.runtime === "claude" ? claudeRoot : root, version, revision } }));
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ schemaVersion: 1, generation: rebound.value, installations: installed, originKey });
  expect(granted.at(-1)).toMatchObject({ operation, holder, common, own, executionPath, selectionId: turnId, previous, installations: installed });
  expect((await invoke({ ...operation, action: "rollback" })).ok).toBeFalse();
  expect(await invoke({ ...operation, action: "rollback", generation: rebound.value })).toEqual({ ok: true, value: true });
  expect(legacyWriterRefusal(cwd, runner)).toBeUndefined();
  writeFileSync(file, floor);
  expect(await invoke({ ...operation, action: "rollback" })).toEqual({ ok: true, value: true });
  expect(legacyWriterRefusal(cwd, runner)).toBeUndefined();
  expect(remote("show-ref")).toBe(before);
  expect(repo.git("rev-parse", "HEAD")).toBe(main);
}
