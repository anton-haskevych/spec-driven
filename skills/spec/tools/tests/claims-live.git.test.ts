import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { realpathSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { heldByOthers } from "../claims/live";
import { claimsDir, takeClaim, type Claim } from "../claims/store";
import { gitAt } from "../core/git";
import type { RunOptions } from "../core/run";
import type { Liveness } from "../runtime/liveness";
import { managedReaders } from "../runtime/codex/managed";
import { sessionKey } from "../runtime/identity";
import { legacyClaudeRef } from "../sessions/own";
import { claudePublished, codexPublished, featurePublished, nativeHosts } from "./managed-host-fixture";
import { recoveryChecks } from "./entry-recovery";
import { claim as claimOf } from "./factories";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { cycleRefreshChecks } from "./cycle-refresh";
import { joinedCycleChecks } from "./joined-cycle";
import { nativePickupChecks } from "./native-pickup";
import { crossHostChecks } from "./cross-host-trial";
import { parallelHandoffChecks } from "./parallel-handoff";
import { publicationChecks } from "./native-handoff";
import { entryChecks } from "./managed-entry";
import { managedEditChecks } from "./managed-edit";
import { sharedCycleChecks } from "./shared-cycle";
import { createTree, type Tree } from "./tree";

entryChecks(repoWithOrigin, isolatedRunner, isolatedAsyncRunner);
cycleRefreshChecks(repoWithOrigin, isolatedRunner, isolatedAsyncRunner);
joinedCycleChecks(repoWithOrigin, isolatedRunner, isolatedAsyncRunner);
nativePickupChecks(repoWithOrigin, isolatedRunner);
crossHostChecks(repoWithOrigin, isolatedRunner);
parallelHandoffChecks(repoWithOrigin, isolatedRunner);
publicationChecks(repoWithOrigin, isolatedRunner);
managedEditChecks(repoWithOrigin, isolatedRunner, isolatedAsyncRunner);
sharedCycleChecks(repoWithOrigin, isolatedRunner, isolatedAsyncRunner);
recoveryChecks(repoWithOrigin, isolatedRunner, isolatedAsyncRunner);

describe("heldByOthers", () => {
  const progress = "docs/specs/alpha/progress.md";
  const published = "- [ ] Phase 1 — Published → phases/phase-1.md\n";
  const feature = "feat/published";
  let repo: TestRepo;
  let author: WorkingCopy;
  let checkout: WorkingCopy;
  let claude: Tree;
  let dir = "";
  const runner = { run: (argv: readonly string[], options?: RunOptions) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
  const claim = (spec: string, phase: string, sessionId: string, sessionName?: string): Claim => claimOf({ spec, phase, sessionId, ...(sessionName ? { sessionName } : {}), workspace: "/w", claimedAt: "t" });
  const live = (sessionId: string) =>
    claude.write(`sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId, cwd: "/w", procStart: "start", status: "busy", updatedAt: 1 }));

  beforeAll(() => {
    repo = repoWithOrigin("spec-claims-live-");
    repo.write("docs/specs/alpha/CLAUDE.md", "# Alpha");
    repo.write(progress, published);
    repo.write("docs/specs/alpha/phases/phase-1.md", "## Deliverables\n- [ ] A\n");
    repo.commitAll("published spec");
    repo.git("push", "origin", "main");
    author = repo.clone("publisher");
    author.git("switch", "-c", feature);
    author.git("push", "origin", feature);
    checkout = repo.clone("reader");
    checkout.git("switch", feature);
    const resolved = claimsDir(gitAt(repo.dir, isolatedRunner));
    if (!resolved.ok) throw new Error(resolved.reason);
    dir = resolved.value;
  });
  afterEach(() => {
    repo.write(progress, published);
    rmSync(dir, { recursive: true, force: true });
    claude?.cleanup();
  });
  afterAll(() => repo.cleanup());

  function hosts(directory = repo.dir) {
    claude = createTree("spec-managed-claude-");
    const cwd = realpathSync(directory);
    claude.write("sessions/123456.json", JSON.stringify({
      sessionId: "same", pid: 123456, procStart: "Thu Oct  1 22:53:33 2026", cwd, status: "busy", updatedAt: 1,
    }));
    return { ...nativeHosts(cwd, realpathSync(claude.root), isolatedRunner, isolatedAsyncRunner), cwd };
  }

  test("published status uses the initiating Codex session and preserves local work and remote refs", () =>
    codexPublished(repo, author, progress, hosts()), 30_000);

  test("Claude published interpolation requires its own live ancestor and preserves unsent work and origin", () =>
    claudePublished(repo, progress, hosts()), 30_000);

  test("published status follows origin when a stale or advanced feature lacks the spec or phase", () =>
    featurePublished(repo, author, checkout, feature, progress, published, hosts(checkout.dir)), 30_000);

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
    expect(state.prLists).toEqual(new Set(["open", "all"]));
    expect(first.value.prs).toMatchObject({ ok: false, reason: "GitHub unavailable" });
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

  test("lists phases held by another live session, not the caller's own or a closed session's", async () => {
    claude = createTree("spec-claims-live-claude-");
    live("s-other");
    takeClaim(dir, claim("a", "1", "s-other", "a execute 1"), () => false);
    takeClaim(dir, claim("a", "2", "s-me"), () => false);
    takeClaim(dir, claim("a", "3", "s-closed"), () => false);
    const held = await heldByOthers(repo.dir, { runner, claudeHome: claude.root, env: { CLAUDE_CODE_SESSION_ID: "s-me" } });
    if ("ok" in held) throw new Error(held.reason);
    expect([...held]).toEqual([["a#1", "a execute 1"]]);
  });

  test("when liveness is unknown every other session's claim counts as held", async () => {
    claude = createTree("spec-claims-live-claude-");
    takeClaim(dir, claim("a", "1", "s-other"), () => false);
    const held = await heldByOthers(repo.dir, { runner, claudeHome: join(claude.root, "missing"), env: {} });
    if ("ok" in held) throw new Error(held.reason);
    expect([...held]).toEqual([["a#1", "session s-other"]]);
  });

  test("a matching alias cannot hide an unobserved claimant or a malformed identity", async () => {
    claude = createTree("spec-claims-live-claude-");
    live("s-me");
    const deps = { runner, claudeHome: claude.root, env: { CLAUDE_CODE_SESSION_ID: "s-me" } };
    const path = ".git/spec-board/claims/a#1.json";
    for (const runtime of ["codex", "claude"]) {
      const ref = { source: { runtime, key: "unobserved" }, id: "s-me" };
      repo.write(path, JSON.stringify({ ...claim("a", "1", "s-me"), schemaVersion: 1, ref }));
      expect(await heldByOthers(repo.dir, deps)).toEqual(new Map([["a#1", "session s-me"]]));
    }
    repo.write(path, JSON.stringify({ ...claim("a", "1", "s-me"), schemaVersion: 9 }));
    expect(await heldByOthers(repo.dir, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("unsupported") });
  });

  test("a Codex session holds its claim until there is evidence that it ended", async () => {
    claude = createTree("spec-claims-live-claude-");
    const id = "codex-0190aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee";
    takeClaim(dir, claim("a", "1", id), () => false);
    const deps = { runner, claudeHome: claude.root, env: {} };
    const held = new Map([["a#1", expect.any(String)]]);
    const known = (liveness: Liveness) => heldByOthers(repo.dir, { ...deps, evidence: async () => new Map([[id, liveness]]) });
    expect(await heldByOthers(repo.dir, deps)).toEqual(held);
    expect(await known({ kind: "unknown", reason: "no answer" })).toEqual(held);
    expect(await known({ kind: "ended", proof: "turn-finished" })).toEqual(new Map());
  });

  test("outside a git repo nothing is held", async () => {
    claude = createTree("spec-claims-live-claude-");
    expect(await heldByOthers(claude.root, { runner, claudeHome: claude.root, env: {} })).toEqual(new Map());
  });
});
