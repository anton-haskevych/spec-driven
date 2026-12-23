import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ClaudeCaptureDeps, captureActiveClaude } from "../runtime/claude/active-capture";
import { inspectCandidate, type CandidateAssets } from "../runtime/codex/candidate";
import type { LiveSession } from "../sessions/live";
import { legacyClaudeRef } from "../sessions/own";
import { liveSession } from "./factories";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { strictRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const signal = new AbortController().signal;
const sessionId = crypto.randomUUID();
const pid = process.ppid + 1;
const procStart = "Thu Oct  1 22:53:33 2026";
const nextStart = "Fri Oct  2 22:53:33 2026";
const listing = ["claude", "plugin", "list", "--json"];
const git = ["git", "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--absolute-git-dir"];
let plugin: Tree, project: Tree;
let assets: CandidateAssets;
let capture: typeof captureActiveClaude;
let main: string, cwd: string, common: string, home: string;

beforeAll(async () => {
  plugin = createTree("claude-entry-package-");
  const root = realpathSync(plugin.root);
  copyCandidateFiles(root, { includeTests: false });
  const inspected = inspectCandidate(root);
  if (!inspected.ok) throw Error(inspected.reason);
  assets = inspected.value;
  main = join(root, "skills/spec/tools/spec.ts");
  const adapter: typeof import("../runtime/claude/active-capture") =
    await import(join(root, "skills/spec/tools/runtime/claude/active-capture.ts"));
  capture = adapter.captureActiveClaude;
});
afterAll(() => plugin?.cleanup());

function register(changes: Partial<LiveSession> = {}, file = "current") {
  const session = liveSession({ pid, procStart, sessionId, cwd, status: "busy", ...changes });
  project.write("home/sessions/" + file + ".json", JSON.stringify(session));
}

beforeEach(() => {
  project = createTree("claude-entry-");
  cwd = join(realpathSync(project.root), "checkout");
  common = join(cwd, ".git");
  mkdirSync(common, { recursive: true });
  home = join(realpathSync(project.root), "home");
  register();
});
afterEach(() => project.cleanup());

function processes(ancestor = pid, start = procStart) {
  return strictRunner([
    [git, { stdout: [cwd, common, common, ""].join("\n") }],
    [["ps", "-o", "pid=,lstart=", "-p", String(ancestor)], { stdout: ancestor + " " + start + "\n" }],
    [["ps", "-o", "ppid=", "-p", String(process.ppid)], { stdout: String(ancestor) }],
  ]);
}

function fixture() {
  const entry: ReturnType<ClaudeCaptureDeps["entry"]> = { cwd, main, argv: [process.execPath, main, "context", "-"], env: {} };
  const row = { id: "spec-driven@spec-driven-marketplace", scope: "user", version: assets.version,
    enabled: true, installPath: assets.root };
  const catalog: { rows: (typeof row & { projectPath?: string })[]; during(): void } = { rows: [row], during() {} };
  const calls: { argv: readonly string[]; cwd?: string }[] = [];
  const deps: ClaudeCaptureDeps = {
    claudeHome: home, entry: () => entry, runner: processes(),
    marketplace: { async run(argv, options) {
      calls.push({ argv, cwd: options?.cwd });
      catalog.during();
      return { code: 0, stdout: JSON.stringify(catalog.rows), stderr: "" };
    } },
  };
  async function open() {
    const result = await capture(signal, deps);
    if (!result.ok) throw Error(result.reason);
    return result.value;
  }
  return { entry, row, catalog, calls, deps, open };
}

test("the executing interpolation pins a unique entry and live ancestor without exported ID or init", async () => {
  const { open, calls, entry } = fixture();
  const { receipt, refresh } = await open();
  const expected = structuredClone(receipt);
  expect(receipt).toEqual({
    kind: "claude-entry", assetsAtEntry: assets, scope: "user", selectionId: expect.any(String),
    ref: legacyClaudeRef(sessionId), pid, procStart, cwd, common, gitDir: common,
  });
  receipt.ref.id = "forged";
  receipt.assetsAtEntry.root = cwd;
  expect(await refresh(signal)).toEqual({ ok: true, value: expected });
  expect(calls).toEqual([{ argv: listing, cwd }, { argv: listing, cwd }]);
  entry.env = { CLAUDE_PLUGIN_ROOT: assets.root, CLAUDE_SKILL_DIR: join(assets.root, "skills/spec"),
    CLAUDE_CODE_SESSION_ID: sessionId, CLAUDE_CONFIG_DIR: home };
  expect((await open()).receipt.selectionId).not.toBe(receipt.selectionId);
});

test("a matching catalog or environment alone cannot select an entry", async () => {
  const { deps, calls, entry } = fixture();
  const original = structuredClone(entry);
  for (const patch of [
    { main: join(cwd, "spec.ts") }, { argv: ["bun", main, "context", "execute"] },
    { argv: ["bun", "other", "context", "-"] }, { argv: [...entry.argv, "more"] }, { cwd: home },
    ...[{ CODEX_THREAD_ID: sessionId }, { CLAUDE_CODE_SESSION_ID: "other" }, { CLAUDE_CONFIG_DIR: cwd },
      { CLAUDE_SKILL_DIR: home }, { CLAUDE_PLUGIN_ROOT: cwd }, { GIT_DIR: common }].map(env => ({ env })),
  ]) {
    Object.assign(entry, original, patch);
    expect((await capture(signal, deps)).ok, JSON.stringify(patch)).toBeFalse();
  }
  Object.assign(entry, original);
  for (const patch of [{ parkedJobId: "parked" }, { status: "idle" }, { cwd: home }, { procStart: nextStart }] satisfies Partial<LiveSession>[]) {
    register(patch);
    expect((await capture(signal, deps)).ok).toBeFalse();
  }
  register();
  deps.runner = strictRunner([[git, { stdout: [cwd, common, common, ""].join("\n") }],
    [["ps", "-o", "pid=,lstart=", "-p", String(pid)], { stdout: pid + " " + procStart + "\n" }]]);
  expect((await capture(signal, deps)).ok).toBeFalse();
  deps.runner = processes();
  register({ sessionId: "another" }, "duplicate");
  expect((await capture(signal, deps)).ok).toBeFalse();
  expect(calls).toBeEmpty();
});

test("a restarted ancestor, reused PID, or new session invalidates the earlier capture", async () => {
  for (const change of [{ pid: pid + 1 }, { procStart: nextStart }, { sessionId: "replacement" }]) {
    const { open, deps, calls } = fixture();
    const { refresh } = await open();
    register(change);
    deps.runner = processes(change.pid, change.procStart);
    expect((await refresh(signal)).ok).toBeFalse();
    expect(calls).toHaveLength(1);
    expect((await open()).receipt).toMatchObject(change.sessionId ? { ref: legacyClaudeRef(change.sessionId) } : change);
    register();
    deps.runner = processes();
    expect((await refresh(signal)).ok).toBeFalse();
  }
});

test("ambiguous or missing checkout evidence stops before marketplace discovery", async () => {
  const { deps, calls } = fixture();
  const stdout = [cwd, common, common, ""].join("\n");
  for (const reply of [{ code: 1, stdout }, { stderr: "partial", stdout }, { stdout: stdout + "extra\n" },
    { stdout: [cwd, common, "relative", ""].join("\n") }, { stdout: [cwd, common, ""].join("\n") }]) {
    deps.runner = strictRunner([[git, reply]]);
    expect((await capture(signal, deps)).ok).toBeFalse();
    expect(deps.runner).toMatchObject({ calls: [git] });
  }
  expect(calls).toBeEmpty();
});

test("the caller must survive the catalog read at entry and during refresh", async () => {
  const { open, deps, catalog } = fixture();
  const { refresh } = await open();
  catalog.during = () => register({ sessionId: "different" });
  expect((await refresh(signal)).ok).toBeFalse();
  register();
  expect((await capture(signal, deps)).ok).toBeFalse();
});

test("refresh requires the same enabled marketplace path, version and effective scope", async () => {
  const { open, catalog, row } = fixture();
  const other = realpathSync(join(import.meta.dir, "../../../.."));
  for (const patch of [{ version: "stale" }, { enabled: false }, { installPath: other },
    { scope: "project", projectPath: cwd }, { id: "spec-driven@inline" }]) {
    catalog.rows = [row];
    const { refresh } = await open();
    catalog.rows = [{ ...row, ...patch }];
    expect((await refresh(signal)).ok, JSON.stringify(patch)).toBeFalse();
  }
  catalog.rows = [{ ...row, scope: "project", projectPath: home }, { ...row, scope: "local", projectPath: cwd }];
  const { receipt, refresh } = await open();
  expect(receipt.scope).toBe("local");
  catalog.rows.push(row);
  expect((await refresh(signal)).ok).toBeFalse();
});

test("same-version bytes changed during initial lookup or before refresh cannot become the load pin", async () => {
  const { open, deps, catalog } = fixture();
  const file = join(assets.root, "skills/spec/resume.md");
  const bytes = readFileSync(file);
  const { refresh } = await open();
  try {
    catalog.during = () => writeFileSync(file, "replaced");
    expect((await capture(signal, deps)).ok).toBeFalse();
    catalog.during = () => {};
    expect((await refresh(signal)).ok).toBeFalse();
  } finally {
    writeFileSync(file, bytes);
  }
});

test("identical entry bytes and Git paths do not mask physical replacement", async () => {
  const { open } = fixture();
  const saved = join(project.root, "saved-entry");
  const { refresh } = await open();
  renameSync(main, saved);
  try {
    copyFileSync(saved, main);
    expect(inspectCandidate(assets.root)).toEqual({ ok: true, value: assets });
    expect((await refresh(signal)).ok).toBeFalse();
  } finally {
    renameSync(saved, main);
  }
  const fresh = await open();
  renameSync(common, common + "-old");
  mkdirSync(common);
  expect((await fresh.refresh(signal)).ok).toBeFalse();
});

test("failed, cancelled, missing and stalled evidence is refused without leaking private details", async () => {
  const { deps, calls, open } = fixture();
  expect((await capture(AbortSignal.abort(), deps)).ok).toBeFalse();
  expect(calls).toBeEmpty();
  const { refresh } = await open();
  deps.marketplace = { run: () => new Promise(() => {}) };
  expect((await refresh(AbortSignal.timeout(100))).ok).toBeFalse();
  deps.marketplace = { async run() { throw Error("private payload"); } };
  const failed = await capture(signal, deps);
  expect(failed.ok).toBeFalse();
  expect(JSON.stringify(failed)).not.toContain("private payload");
  rmSync(join(home, "sessions"), { recursive: true });
  expect((await capture(signal, fixture().deps)).ok).toBeFalse();
});
