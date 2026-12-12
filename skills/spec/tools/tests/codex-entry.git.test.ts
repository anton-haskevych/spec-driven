import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCodexEntry, type CodexEntryDeps, type CodexEntryRequest } from "../runtime/codex/entry";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { SessionRef } from "../runtime/sessions";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { createContextFixture } from "./context-fixture";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { gitAt } from "../core/git";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { serializeDoc } from "../record/document";
import { gitRecordPort } from "../record/ref";
import { phaseDoc, specDoc, task } from "./record-factories";

const root = realpathSync(join(import.meta.dir, "../../../.."));
let legacy: TestRepo;
let pilot: TestRepo;
let request: CodexEntryRequest;
let deps: CodexEntryDeps;
let calls: string[];
let threads: Record<string, ReturnType<typeof nativeThread>>;

beforeEach(() => {
  legacy = repoWithOrigin("codex-entry-legacy-");
  pilot = repoWithOrigin("codex-entry-pilot-");
  const fixture = createContextFixture();
  cpSync(join(fixture.project, "docs"), join(pilot.dir, "docs"), { recursive: true });
  fixture.cleanup();
  const assets = inspectCandidate(root);
  if (!assets.ok) throw new Error(assets.reason);
  request = { cwd: realpathSync(pilot.dir), legacyProjectDir: legacy.dir, revision: assets.value.revision,
    request: { mode: "execute", name: "checkout", hint: "2" } };
  calls = [];
  threads = { "native-own": nativeThread("native-own", request.cwd) };
  deps = { assets: assets.value, hookStateDir: pilot.root, env: { CODEX_THREAD_ID: "native-own" }, runner: isolatedRunner, now: () => "2026-11-09T12:00:00Z",
    observe: fixtureObserver(threads, calls),
  };
});
afterEach(() => { legacy?.cleanup(); pilot?.cleanup(); });

function output(result: Awaited<ReturnType<typeof runCodexEntry>>): string {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

test("native recon descendants remain loaded through bootstrap and recall", async () => {
  threads.child = nativeThread("child", request.cwd, "native-own");
  threads.grandchild = nativeThread("grandchild", request.cwd, "child");
  expect(output(await runCodexEntry(request, deps))).toContain("Workflow: local-pilot");
  expect(output(await runCodexEntry({ ...request, command: ["lessons", "recall", "code.ts"] }, deps))).toContain("Workflow: local-pilot");
  threads.independent = nativeThread("independent", request.cwd);
  threads.independent.thread.forkedFromId = "native-own";
  expect(await runCodexEntry(request, deps)).toMatchObject({ ok: false, reason: "another native session occupies the exclusive pilot checkout" });
});

function withOtherSession(cwd: string, ref?: SessionRef): CodexEntryDeps {
  const observe = deps.observe;
  return { ...deps, observe: async (input) => {
    const report = await observe(input);
    const own = report.snapshot.sessions[0]!;
    const other = { ...own, cwd, ref: ref ?? { ...own.ref, id: "native-other" } };
    return { ...report, snapshot: { ...report.snapshot, sessions: [own, other] } };
  } };
}

test("exclusive pilot refuses direct, nested and filesystem-aliased occupation", async () => {
  const nested = join(request.cwd, "nested");
  mkdirSync(nested);
  const alias = join(legacy.root, "pilot-alias");
  symlinkSync(request.cwd, alias, "dir");
  const childAlias = join(legacy.root, "child-alias");
  symlinkSync(nested, childAlias, "dir");
  for (const cwd of [request.cwd, nested, alias, join(alias, "nested"), childAlias]) {
    expect(realpathSync(cwd).startsWith(request.cwd)).toBe(true);
    expect(await runCodexEntry(request, withOtherSession(cwd))).toMatchObject({
      ok: false, reason: "another native session occupies the exclusive pilot checkout",
    });
  }
});

test("unrelated and prefix-neighbor directories do not occupy the pilot", async () => {
  const neighbor = `${request.cwd}-neighbor`;
  mkdirSync(neighbor);
  const alias = join(legacy.root, "unrelated-alias");
  symlinkSync(legacy.dir, alias, "dir");
  for (const cwd of [legacy.dir, neighbor, alias]) {
    expect(output(await runCodexEntry(request, withOtherSession(cwd)))).toContain("Workflow: local-pilot");
  }
});

test("unresolvable or relative other-session cwd evidence refuses conservatively", async () => {
  const missing = join(legacy.root, "missing");
  const dangling = join(legacy.root, "dangling");
  const cycle = join(legacy.root, "cycle");
  symlinkSync(missing, dangling, "dir");
  symlinkSync(cycle, cycle, "dir");
  for (const cwd of [missing, dangling, cycle, "relative", ""]) {
    expect(await runCodexEntry(request, withOtherSession(cwd))).toMatchObject({
      ok: false, reason: "native session cwd evidence unavailable; exclusive pilot use cannot be verified",
    });
  }
});

test("equal native IDs on another source or runtime are not excluded as self", async () => {
  for (const source of [{ runtime: "codex", key: "other-source" }, { runtime: "claude", key: "configured-local-daemon" }] as const) {
    expect(await runCodexEntry(request, withOtherSession(request.cwd, { source, id: "native-own" }))).toMatchObject({
      ok: false, reason: "another native session occupies the exclusive pilot checkout",
    });
  }
});

test("native entry binds candidate bytes, actual ID/cwd and one scan to stored context", async () => {
  pilot.write(".claude/taxonomy.md", "## area\n- `cart`");
  const text = output(await runCodexEntry(request, deps));
  expect(text).toContain("Workflow: local-pilot");
  expect(text).toContain("## area\n- `cart`");
  expect(text).toContain(`Candidate: ${root}`);
  expect(text).toContain(request.revision);
  expect(text).toContain("native-own");
  expect(text).toContain(request.cwd);
  expect(text).toContain("Picked: Phase 2");
  expect(text).toContain("Taxonomy");
  expect(text).toContain("Ownership: not acquired");
  expect(calls).toEqual(["thread/loaded/list", "thread/read", "close"]);
  expect(pilot.git("status", "--porcelain")).toContain("docs/");
});

test("missing/conflicting identity and wrong candidate revision refuse before Git/native work", async () => {
  const noGit = { run() { throw new Error("must not read Git"); } };
  for (const env of [{}, { CODEX_THREAD_ID: "native-own", CLAUDE_CODE_SESSION_ID: "native-own" }, { CLAUDE_CODE_SESSION_ID: "claude" }]) {
    expect((await runCodexEntry(request, { ...deps, env, runner: noGit })).ok).toBe(false);
  }
  const result = await runCodexEntry({ ...request, revision: "sha256:wrong" }, { ...deps, runner: noGit });
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("candidate revision") });
  expect(calls).toEqual([]);
});

test("unsupported modes/actions and inference refuse before any native reads or legacy dispatch", async () => {
  const noGit = { run() { throw new Error("must not read Git"); } };
  for (const command of [["claim", "take", "checkout", "2"], ["trees", "prune", "--apply"], ["push"], ["phase", "deployed", "checkout", "2", "--land"]]) {
    expect(await runCodexEntry({ ...request, command }, { ...deps, runner: noGit })).toMatchObject({ ok: false, reason: expect.stringContaining("local-pilot") });
  }
  expect((await runCodexEntry({ ...request, request: { mode: "review", name: "checkout", hint: "2" } }, deps)).ok).toBe(false);
  expect((await runCodexEntry({ ...request, request: { mode: "execute" } }, deps)).ok).toBe(false);
  expect(calls).toEqual([]);
});

test("same-common-directory and linked pilot checkouts refuse before native access", async () => {
  expect(await runCodexEntry({ ...request, legacyProjectDir: request.cwd }, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("common directory") });
  const tree = pilot.addWorktree("sibling", "feat/sibling");
  expect((await runCodexEntry({ ...request, cwd: realpathSync(tree.dir) }, deps)).ok).toBe(false);
  expect((await runCodexEntry(request, deps)).ok).toBe(false);
  expect(calls).toEqual([]);
});

test("unknown phase/prep layouts refuse rather than falling back to a free phase or empty pack", async () => {
  expect((await runCodexEntry({ ...request, request: { mode: "execute", name: "checkout", hint: "99" } }, deps)).ok).toBe(false);
  writeFileSync(join(pilot.dir, "docs/specs/checkout/progress.md"), "");
  expect((await runCodexEntry(request, deps)).ok).toBe(false);
  expect(calls).toEqual([]);
});

test("joined plans keep local context but refuse changes before dispatch", async () => {
  writeFileSync(join(pilot.dir, "docs/specs/checkout/progress.md"), "> On the board since 2026-11-11.\n");
  const port = gitRecordPort(gitAt(pilot.dir, isolatedRunner));
  if (!port) throw new Error("no origin");
  const docs = {
    [specDocPath("checkout")]: specDoc({ name: "checkout", phases: ["2"] }),
    [phaseDocPath("checkout", "2")]: phaseDoc({ id: "2", file: "phases/phase-2.md", tasks: [task({ id: "2.1", text: "model" })] }),
  };
  const commit = port.commit({ kind: "absent" }, Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })), "record: join checkout");
  if (!commit.ok) throw new Error(commit.reason);
  port.push(commit.value, { kind: "absent" });
  const before = pilot.git("--git-dir", pilot.origin, "rev-parse", "refs/spec-board/record");
  const handoff = { ...request, request: { ...request.request, mode: "handoff" }, continueAt: pilot.git("rev-parse", "HEAD") };
  expect(await runCodexEntry(handoff, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
  expect(output(await runCodexEntry(request, deps))).toContain("Picked: Phase 2");
  for (const command of [["phase", "tick", "checkout", "2", "#1"], ["phase", "note", "checkout", "2", "--clear"]]) {
    expect(await runCodexEntry({ ...request, command }, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("board") });
  }
  expect(pilot.git("--git-dir", pilot.origin, "rev-parse", "refs/spec-board/record")).toBe(before);
}, 30_000);

test("native mismatch/unavailable coverage refuses and alternate-home is not enabled", async () => {
  const observe = deps.observe;
  deps.observe = async (input) => {
    const report = await observe(input);
    return { ...report, discovery: { ...report.discovery, state: "unverified", reason: "current native thread ID/cwd not correlated" } };
  };
  expect((await runCodexEntry(request, deps)).ok).toBe(false);
  calls = [];
  expect((await runCodexEntry(request, { ...deps, env: { CODEX_THREAD_ID: "native-own", CODEX_HOME: "/alternate" } })).ok).toBe(false);
  expect(calls).toEqual([]);
});

test("an observed discovery label cannot replace own cwd, complete coverage or exclusive use", async () => {
  const observe = deps.observe;
  for (const kind of ["cwd", "coverage", "occupied", "duplicate", "wrong-source", "foreign-coverage"] as const) {
    deps.observe = async (input) => {
      const report = await observe(input);
      const own = report.snapshot.sessions[0]!;
      const foreign = { ...input.source, key: "another-daemon" };
      if (kind === "wrong-source") return { ...report, discovery: { ...report.discovery, source: foreign } };
      if (kind === "foreign-coverage") return { ...report, snapshot: { ...report.snapshot, coverage: [{ source: foreign, state: "complete" }] } };
      if (kind === "duplicate") return { ...report, snapshot: { ...report.snapshot, sessions: [own, own] } };
      return { ...report, snapshot: {
        sessions: kind === "occupied" ? [own, { ...own, ref: { ...own.ref, id: "other" } }] : [{ ...own, cwd: kind === "cwd" ? "/wrong" : own.cwd }],
        coverage: kind === "coverage" ? [{ source: input.source, state: "unavailable", reason: "fixture incomplete" }] : report.snapshot.coverage,
      } };
    };
    expect((await runCodexEntry(request, deps)).ok).toBe(false);
  }
});

test("handoff retains the actual mode while loading shared resume context and local validation", async () => {
  request.request.mode = "handoff";
  const text = output(await runCodexEntry(request, deps));
  expect(text).toContain("Request: handoff checkout 2");
  expect(text).toContain('mode="resume"');
  expect(text).not.toContain("Handoff complete");
  expect(output(await runCodexEntry({ ...request, command: ["settings"] }, deps))).toContain("plugin defaults");
});

test("stored claims cannot bypass ownership refusal through explicit phase hints or local mutations", async () => {
  const dir = join(pilot.dir, ".git/spec-board/claims");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "checkout#2.json"), JSON.stringify({ schemaVersion: 1, spec: "checkout", phase: "2", workspace: request.cwd,
    claimedAt: "now", ref: { source: { runtime: "codex", key: "unknown-source" }, id: "other" } }));
  const phase = await Bun.file(join(pilot.dir, "docs/specs/checkout/phases/phase-2.md")).text();
  for (const command of [undefined, ["phase", "tick", "checkout", "2", "#1"]]) {
    expect(await runCodexEntry({ ...request, command }, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("pilot requires no stored claims") });
  }
  expect(await Bun.file(join(pilot.dir, "docs/specs/checkout/phases/phase-2.md")).text()).toBe(phase);
});

test("a sibling arriving during a later scan stops the tick", async () => {
  expect((await runCodexEntry(request, deps)).ok).toBe(true);
  const observe = deps.observe;
  deps.observe = async (input) => {
    const report = await observe(input);
    pilot.addWorktree("appeared", "feat/appeared");
    return report;
  };
  const file = Bun.file(join(pilot.dir, "docs/specs/checkout/phases/phase-2.md"));
  const before = await file.text();
  expect((await runCodexEntry({ ...request, command: ["phase", "tick", "checkout", "2", "#1"] }, deps)).ok).toBe(false);
  expect(await file.text()).toBe(before);
});
