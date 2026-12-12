import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { PickupConfirmation } from "../commands/managed-pickup";
import type { Env } from "../core/env";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { selectClaudeEntry, type ClaudeEntryDeps } from "../runtime/claude/managed-entry";
import { installedPair } from "../runtime/codex/ownership-entry";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import { liveSession } from "./factories";
import { gitStub, notARepoRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const own = legacyClaudeRef("current");
const target = { spec: "alpha", phase: "2a", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main", docs: "main" } as const;
const operation = { action: "execute", shared: true, generation: crypto.randomUUID(), target } as const;
const managed = { revision: "sha256:" + "b".repeat(64), claudeRoot: "/claude", codexRoot: "/codex", expectedOwn: own, operation };
const pid = process.ppid + 1;
const procStart = "Thu Oct  1 22:53:33 2026";
let tree: Tree;
let cwd: string;
let deps: ClaudeEntryDeps;
let interpolations: string[][];

function register(dir = cwd, parkedJobId?: string) {
  const row = liveSession({ pid, procStart, sessionId: own.id, cwd: dir, parkedJobId });
  tree.write("home/sessions/" + pid + ".json", JSON.stringify(row));
}

beforeEach(() => {
  tree = createTree();
  cwd = realpathSync(tree.root);
  tree.spec("alpha", {});
  register();
  interpolations = [];
  deps = {
    env: {}, claudeHome: join(cwd, "home"), startDirs: () => new Map(),
    runner: gitStub({ commonDir: join(cwd, ".git"), answers: [
      [["ps", "-o", "pid=,lstart=", "-p", String(pid)], { stdout: pid + " " + procStart + "\n" }],
      [["ps", "-o", "ppid=", "-p", String(process.ppid)], { stdout: String(pid) }],
    ] }),
    pair: ({ claudeRoot, codexRoot, revision }) => ({ ok: true, value: [
      { source: CLAUDE_CODE_SOURCE, candidate: { root: claudeRoot, version: "test", revision } },
      { source: LOCAL_CODEX, candidate: { root: codexRoot, version: "test", revision } },
    ] }),
    interpolate: async (argv) => { interpolations.push([...argv]); return "ordinary pack"; },
  };
});
afterEach(() => tree.cleanup());

const execute = () => ({ cwd, args: ["execute alpha phase 2a\n"], kind: "managed", managed } as const);

test("ordinary interpolation keeps raw arguments, requires no pair and still honors the legacy writer gate", async () => {
  const args = ["prep a new idea!\n"];
  const request = { cwd, args, kind: "ordinary" } as const;
  deps.pair = () => { throw Error("unexpected installation check"); };
  expect(await selectClaudeEntry(request, { ...deps, runner: notARepoRunner }))
    .toEqual({ ok: true, value: { kind: "ordinary", context: "ordinary pack" } });
  expect(await selectClaudeEntry(request, deps))
    .toEqual({ ok: true, value: { kind: "ordinary", context: "ordinary pack" } });
  tree.write(".git/spec-board/writer-floor.json", "{}");
  expect(await selectClaudeEntry(request, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("writer protection:") });
  expect((await selectClaudeEntry(request, { ...deps, env: { CODEX_THREAD_ID: own.id } })).ok).toBeFalse();
  expect(interpolations).toEqual([["context", ...args], ["context", ...args]]);
});

test("Claude's registered caller and exact request are bound even without an exported session ID", async () => {
  const input = structuredClone(execute());
  const result = selectClaudeEntry(input, deps);
  input.managed.expectedOwn.id = "changed";
  expect(await result).toEqual({ ok: true, value: { kind: "managed", request: { ...managed, cwd, runtime: "claude" } } });
  tree.spec("2fa", {});
  const numeric = { ...operation, target: { ...target, spec: "2fa" } };
  expect((await selectClaudeEntry({ ...execute(), args: ["2fa", "phase-2a", "EXECUTE!"], managed: { ...managed, operation: numeric } }, deps)).ok).toBeTrue();
  expect(interpolations).toBeEmpty();
});

test("managed requests never infer, redirect or fall through to ordinary interpolation", async () => {
  for (const raw of ["", "alpha", "resume alpha 2a", "execute phase 2a", "execute beta 2a", "execute alpha", "execute alpha 2",
    "execute alpha 2a extra", "execute alpha next", "status alpha 2a", "execute alpha 2a --confirmed"]) {
    expect((await selectClaudeEntry({ ...execute(), args: [raw] }, deps)).ok).toBeFalse();
  }
  const missing = { ...operation, generation: "" };
  expect((await selectClaudeEntry({ ...execute(), managed: { ...managed, operation: missing } }, deps)).ok).toBeFalse();
  tree.write("sub/docs/specs/alpha/CLAUDE.md", "duplicate");
  expect((await selectClaudeEntry(execute(), deps)).ok).toBeFalse();
  expect(interpolations).toBeEmpty();
});

test("a failed or interrupted package inspection never opens the ordinary route", async () => {
  expect((await selectClaudeEntry(execute(), { ...deps, pair: installedPair })).ok).toBeFalse();
  deps.pair = () => { throw Error("unreadable package"); };
  expect((await selectClaudeEntry(execute(), deps)).ok).toBeFalse();
  expect(interpolations).toBeEmpty();
});

test("wrong source, wrong cwd, parked session and stale package evidence stop selection", async () => {
  const env = { CLAUDE_CODE_SESSION_ID: own.id, CLAUDE_PLUGIN_ROOT: "/claude", CLAUDE_SKILL_DIR: "/claude/skills/spec" };
  expect((await selectClaudeEntry(execute(), { ...deps, env })).ok).toBeTrue();
  const conflicts: Env[] = [{ CLAUDE_CODE_SESSION_ID: "other" }, { CODEX_THREAD_ID: own.id }, { CLAUDE_CONFIG_DIR: cwd },
    { CLAUDE_PLUGIN_ROOT: "/different" }, { CLAUDE_SKILL_DIR: "/other/skills/spec" }];
  for (const env of conflicts) expect((await selectClaudeEntry(execute(), { ...deps, env })).ok).toBeFalse();
  for (const expectedOwn of [legacyClaudeRef("other"), { source: LOCAL_CODEX, id: own.id },
    { source: { ...CLAUDE_CODE_SOURCE, key: "other" }, id: own.id }]) {
    expect((await selectClaudeEntry({ ...execute(), managed: { ...managed, expectedOwn } }, deps)).ok).toBeFalse();
  }
  register(join(cwd, "home"));
  expect((await selectClaudeEntry(execute(), deps)).ok).toBeFalse();
  register(cwd, "parked");
  expect((await selectClaudeEntry(execute(), { ...deps, env: { CLAUDE_CODE_SESSION_ID: own.id } })).ok).toBeFalse();
  expect(interpolations).toBeEmpty();
});

test("only separate confirmation of this session's exact resume can proceed to the receipt check", async () => {
  const confirmation: PickupConfirmation = {
    ...target, own, cwd, originKey: "origin", holder: { user: "spec-tests", host: "local" },
    main: "c".repeat(40), plan: "files", recordHead: null,
  };
  const orient = { ...execute(), args: ["resume alpha phase2a"], managed: { ...managed, operation: { ...operation, action: "resume" } } } as const;
  const confirm = { ...operation, action: "confirm", confirmed: true, confirmation } as const;
  const next = { ...orient, managed: { ...managed, operation: confirm } };
  expect(await selectClaudeEntry(orient, deps)).toMatchObject({ ok: true, value: { request: { operation: { action: "resume" } } } });
  expect((await selectClaudeEntry(next, deps)).ok).toBeFalse();
  expect((await selectClaudeEntry({ ...execute(), confirmed: true }, deps)).ok).toBeFalse();
  expect((await selectClaudeEntry({ ...next, confirmed: true }, deps)).ok).toBeTrue();
  for (const stale of [{ cwd: "/other" }, { phase: "3" }, { head: "d".repeat(40) }, { own: legacyClaudeRef("other") }]) {
    const changed = { ...confirm, confirmation: { ...confirmation, ...stale } };
    expect((await selectClaudeEntry({ ...next, confirmed: true, managed: { ...managed, operation: changed } }, deps)).ok).toBeFalse();
  }
  expect(interpolations).toBeEmpty();
});
