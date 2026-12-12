import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { realpathSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { heldByOthers } from "../claims/live";
import { claimsDir, takeClaim, type Claim } from "../claims/store";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner, RunOptions } from "../core/run";
import { managedReaders } from "../runtime/codex/managed";
import type { ReadOnlyRpc } from "../runtime/codex/transport";
import { sessionKey } from "../runtime/identity";
import { legacyClaudeRef } from "../sessions/own";
import { nativeThread } from "./codex-fixture";
import { claim as claimOf } from "./factories";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { createTree, type Tree } from "./tree";

function nativeHosts(cwd: string, claudeHome: string) {
  const state = {
    reads: 0, closed: 0, processes: true, newHolder: false, socketPath: "/fixture/control.sock",
    threads: ["same"], cwd, env: {} as Record<string, string>,
  };
  const runner: Runner = { run(argv, options) {
    if (argv[0] === "ps") {
      if (!state.processes) return { code: 1, stdout: "", stderr: "failed" };
      return { code: 0, stdout: argv[2] === "ppid=" ? "123456" : "123456 Thu Oct  1 22:53:33 2026\n", stderr: "" };
    }
    if (state.newHolder && argv.includes("GIT_AUTHOR_IDENT")) return { code: 0, stdout: "Someone else <other@local>", stderr: "" };
    return isolatedRunner.run(argv, options);
  } };
  const asyncRunner: AsyncRunner = { async run(argv, options) {
    if (argv.join(" ") === "codex app-server daemon version") return { code: 0, stderr: "", stdout: JSON.stringify({
      status: "running", appServerVersion: "0.177.1", cliVersion: "0.177.1", socketPath: state.socketPath,
    }) };
    if (argv[0] === "gh") return { code: 0, stdout: "[]", stderr: "" };
    return isolatedAsyncRunner.run(argv, options);
  } };
  const rpc: ReadOnlyRpc = {
    async request(method, params) {
      if (method === "thread/loaded/list") {
        state.reads++;
        return { ok: true, value: { data: state.threads, nextCursor: null } };
      }
      if (method !== "thread/read") throw new Error("unexpected request");
      return { ok: true, value: nativeThread(String(params.threadId), state.cwd) };
    },
    close() { state.closed++; },
  };
  const connect = async () => ({ ok: true, value: rpc } as const);
  const startDirs = () => new Map([[123456, claudeHome]]);
  return { state, deps: { runner, asyncRunner, env: state.env, claudeHome, startDirs, connect } };
}

describe("heldByOthers", () => {
  let repo: TestRepo;
  let claude: Tree;
  let dir = "";
  const runner = { run: (argv: readonly string[], options?: RunOptions) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
  const claim = (spec: string, phase: string, sessionId: string, sessionName?: string): Claim => claimOf({ spec, phase, sessionId, ...(sessionName ? { sessionName } : {}), workspace: "/w", claimedAt: "t" });
  const live = (sessionId: string) =>
    claude.write(`sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId, cwd: "/w", procStart: "start", status: "busy", updatedAt: 1 }));

  beforeAll(() => {
    repo = repoWithOrigin("spec-claims-live-");
    const resolved = claimsDir(gitAt(repo.dir, isolatedRunner));
    if (!resolved.ok) throw new Error(resolved.reason);
    dir = resolved.value;
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    claude?.cleanup();
  });
  afterAll(() => repo.cleanup());

  function hosts() {
    claude = createTree("spec-managed-claude-");
    const cwd = realpathSync(repo.dir);
    claude.write("sessions/123456.json", JSON.stringify({
      sessionId: "same", pid: 123456, procStart: "Thu Oct  1 22:53:33 2026", cwd, status: "busy", updatedAt: 1,
    }));
    return { ...nativeHosts(cwd, realpathSync(claude.root)), cwd };
  }

  test("managed Claude binds a verified ancestor and refreshes both sources and origin on every read", async () => {
    const { state, deps, cwd } = hosts();
    const managed = await managedReaders(cwd, "claude", deps);
    if (!managed.ok) throw new Error(managed.reason);
    const { own, holder, read } = managed.value;
    expect(own).toEqual(legacyClaudeRef("same"));
    expect(holder).toEqual({ host: hostname(), user: "spec-tests" });
    const first = await read();
    if (!first.ok) throw new Error(first.reason);
    expect(first.value.snapshot.sessions.map((s) => s.ref.source.runtime)).toEqual(["codex", "claude"]);
    expect(first.value.startDirs).toEqual(new Map([[sessionKey(own), deps.claudeHome]]));
    expect(first.value.remoteDocuments).toEqual([]);
    state.threads = [];
    takeClaim(dir, claim("a", "1", "another"), () => false);
    const next = await read();
    if (!next.ok) throw new Error(next.reason);
    expect(next.value.snapshot.sessions.map((s) => s.ref)).toEqual([own]);
    expect(next.value.documents[0]?.claim.ref).toEqual(legacyClaudeRef("another"));
    state.socketPath = "/other.sock";
    expect(await read()).toMatchObject({ ok: false, reason: expect.stringContaining("endpoint changed") });
    expect(state.reads).toBe(3);
    expect(state.closed).toBe(3);
  }, 30_000);

  test("managed Codex cannot rely on an older scan, lost process coverage or changed holder", async () => {
    const { state, deps, cwd } = hosts();
    state.env.CODEX_THREAD_ID = "same";
    const managed = await managedReaders(cwd, "codex", deps);
    if (!managed.ok) throw new Error(managed.reason);
    const { own, read } = managed.value;
    expect(own.source.runtime).toBe("codex");
    state.threads = [];
    expect(await read()).toMatchObject({ ok: false, reason: expect.stringContaining("initiating native") });
    state.threads = ["same"];
    state.processes = false;
    expect(await read()).toMatchObject({ ok: false, reason: expect.stringContaining("ps failed") });
    state.processes = true;
    state.newHolder = true;
    expect(await read()).toMatchObject({ ok: false, reason: expect.stringContaining("holder") });
    expect(state.closed).toBe(3);
  }, 30_000);

  test("managed readers refuse conflicting identities, wrong native cwd and alternate homes", async () => {
    const { state, deps, cwd } = hosts();
    state.env.CLAUDE_CODE_SESSION_ID = "another";
    expect((await managedReaders(cwd, "claude", deps)).ok).toBe(false);
    state.env.CODEX_THREAD_ID = "same";
    expect((await managedReaders(cwd, "codex", deps)).ok).toBe(false);
    delete state.env.CLAUDE_CODE_SESSION_ID;
    for (const key of ["CODEX_HOME", "CLAUDE_CONFIG_DIR"]) {
      state.env[key] = cwd;
      expect((await managedReaders(cwd, "codex", deps)).ok).toBe(false);
      delete state.env[key];
    }
    expect(state.reads).toBe(0);
    state.cwd = deps.claudeHome;
    expect((await managedReaders(cwd, "codex", deps)).ok).toBe(false);
    expect(state.closed).toBe(1);
  });

  test("lists phases held by another live session, not the caller's own or a closed session's", () => {
    claude = createTree("spec-claims-live-claude-");
    live("s-other");
    takeClaim(dir, claim("a", "1", "s-other", "a execute 1"), () => false);
    takeClaim(dir, claim("a", "2", "s-me"), () => false);
    takeClaim(dir, claim("a", "3", "s-closed"), () => false);
    const held = heldByOthers(repo.dir, { runner, claudeHome: claude.root, env: { CLAUDE_CODE_SESSION_ID: "s-me" } });
    if ("ok" in held) throw new Error(held.reason);
    expect([...held]).toEqual([["a#1", "a execute 1"]]);
  });

  test("when liveness is unknown every other session's claim counts as held", () => {
    claude = createTree("spec-claims-live-claude-");
    takeClaim(dir, claim("a", "1", "s-other"), () => false);
    const held = heldByOthers(repo.dir, { runner, claudeHome: join(claude.root, "missing"), env: {} });
    if ("ok" in held) throw new Error(held.reason);
    expect([...held]).toEqual([["a#1", "session s-other"]]);
  });

  test("a matching alias cannot hide an unobserved claimant or a malformed identity", () => {
    claude = createTree("spec-claims-live-claude-");
    live("s-me");
    const deps = { runner, claudeHome: claude.root, env: { CLAUDE_CODE_SESSION_ID: "s-me" } };
    const path = ".git/spec-board/claims/a#1.json";
    for (const runtime of ["codex", "claude"]) {
      const ref = { source: { runtime, key: "unobserved" }, id: "s-me" };
      repo.write(path, JSON.stringify({ ...claim("a", "1", "s-me"), schemaVersion: 1, ref }));
      expect(heldByOthers(repo.dir, deps)).toEqual(new Map([["a#1", "session s-me"]]));
    }
    repo.write(path, JSON.stringify({ ...claim("a", "1", "s-me"), schemaVersion: 9 }));
    expect(heldByOthers(repo.dir, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("unsupported") });
  });

  test("outside a git repo nothing is held", () => {
    claude = createTree("spec-claims-live-claude-");
    expect(heldByOthers(claude.root, { runner, claudeHome: claude.root, env: {} })).toEqual(new Map());
  });
});
