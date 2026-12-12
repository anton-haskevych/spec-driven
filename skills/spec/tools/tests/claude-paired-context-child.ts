import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { payloadCommit } from "../claims/remote";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { routeClaudePickup, runClaudePairedContext } from "../runtime/claude/paired-context";
import { routeClaudeObservation } from "../runtime/claude/paired-observation";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { inspectCandidate } from "../runtime/codex/candidate";
import { managedReaders } from "../runtime/codex/managed";
import { installedPair } from "../runtime/codex/ownership-entry";
import { activateWriter } from "../runtime/writer-contract";
import { withWorkspaceLease } from "../workspaces/coordination";
import { nativeThread } from "./codex-fixture";
import { checkPairedObservations } from "./claude-paired-observation-fixture";
import { liveSession } from "./factories";
import { claimDocument } from "./runtime-claim-factories";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

async function check() {
  const home = homedir();
  const cwd = process.cwd();
  const claudeRoot = join(home, "candidate");
  const codexRoot = join(home, "peer-package");
  const claudeHome = join(home, ".claude");
  const state = join(cwd, ".git/spec-board");
  const locked = () => existsSync(join(state, "workspace.lock"));
  assert.equal(cwd, join(home, "work"));
  assert.equal(process.env.GIT_CONFIG_GLOBAL, "/dev/null");
  assert.equal(Bun.main, join(claudeRoot, "skills/spec/tools/spec.ts"));
  assert.deepEqual(Bun.argv.slice(1), [Bun.main, "context", "-"]);
  const request = await Bun.stdin.text();
  const git = gitAt(cwd, systemRunner);
  assert.equal(realpathSync(unwrap(git.out(["remote", "get-url", "origin"]))), join(home, "origin.git"));
  const { version, revision } = unwrap(inspectCandidate(claudeRoot));
  const sessionId = "namesake";
  const pid = process.ppid;
  const procStart = "Thu Oct  1 22:53:33 2026";
  const session = liveSession({ sessionId, cwd, pid, procStart, status: "busy" });
  mkdirSync(join(claudeHome, "sessions"), { recursive: true });
  const registry = join(claudeHome, "sessions/caller.json");
  writeFileSync(registry, JSON.stringify(session));
  const runner: Runner = { run(argv, options) {
    if (argv[0] === "git") return systemRunner.run(argv, options);
    assert.equal(argv[0], "ps");
    return { code: 0, stdout: pid + " " + procStart + "\n", stderr: "" };
  } };
  const id = "spec-driven@spec-driven-marketplace";
  const plugin = { id, name: "spec-driven", installed: true, enabled: true, availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const skill = { pluginId: id, name: "spec-driven:spec", enabled: true, path: join(codexRoot, "skills/spec/SKILL.md") };
  const daemon = { status: "running", socketPath: join(home, "fake.sock"), cliVersion: "0.177.1", appServerVersion: "0.177.1" };
  const peer = join(home, "peer");
  let drift: "catalog" | "scope" | "caller" | "floor" | "coverage" | "selection" | undefined;
  let captures = 0, catalogs = 0;
  const floorPath = join(state, "writer-floor.json");
  const deps: ClaudePairedDeps = {
    capture: {
      entry: () => ({ cwd: process.cwd(), main: Bun.main, argv: Bun.argv, env: process.env }),
      runner, claudeHome, marketplace: { async run() {
        if (locked()) captures++;
        const scope = locked() && drift === "scope" ? { scope: "project", projectPath: cwd } : { scope: "user" };
        const row = { id, enabled: true, version, installPath: drift === "selection" ? codexRoot : claudeRoot, ...scope };
        return { code: 0, stdout: JSON.stringify([row]), stderr: "" };
      } },
    },
    managed: {
      runner, env: process.env, claudeHome, startDirs: () => new Map(),
      asyncRunner: { async run(argv, options) {
        if (argv[0] === "git") return systemAsyncRunner.run(argv, options);
        if (argv[0] === "gh") return { code: 0, stdout: "[]", stderr: "" };
        assert.equal(argv[0], "codex");
        return { code: 0, stdout: JSON.stringify(daemon), stderr: "" };
      } },
      async connect() {
        if (locked() && drift === "coverage") return { ok: false, reason: "offline" };
        return { ok: true, value: { close() {}, async request(method) {
          if (method === "thread/loaded/list") return { ok: true, value: { data: [sessionId], nextCursor: null } };
          assert.equal(method, "thread/read");
          return { ok: true, value: nativeThread(sessionId, peer) };
        } } };
      },
    },
    codex: { source: LOCAL_CODEX, async request(method) {
      if (method === "skills/list") return { ok: true, value: { data: [{ cwd, skills: [skill], errors: [] }] } };
      if (locked()) {
        catalogs++;
        if (drift === "caller") writeFileSync(registry, JSON.stringify({ ...session, sessionId: "replacement" }));
        if (drift === "floor") writeFileSync(floorPath, "{}");
      }
      const plugins = locked() && drift === "catalog" ? [] : [plugin];
      return { ok: true, value: { marketplaces: [{ name: "spec-driven-marketplace", plugins }], marketplaceLoadErrors: [] } };
    } },
  };

  const installations = unwrap(installedPair({ cwd, runtime: "claude", revision, claudeRoot, codexRoot }));
  const native = unwrap(await managedReaders(cwd, "claude", deps.managed));
  const generation = unwrap(await withWorkspaceLease(cwd, runner, verifyLease => activateWriter({
    projectDir: cwd, runner, own: native.own, installations, inspectCandidate, verifyLease, refreshSessions: native.refreshSessions,
  }, native.initial, true)));
  const floor = readFileSync(floorPath, "utf8");
  const { record } = claimDocument({ spec: "checkout", phase: "2", ref: { source: LOCAL_CODEX, id: sessionId },
    workspace: peer, branch: "feat/peer", sessionName: "Other worker" });
  const remote = { ...record, holder: native.holder, claimGeneration: crypto.randomUUID() };
  const sha = unwrap(payloadCommit(git, JSON.stringify(remote)));
  unwrap(git.out(["push", "-q", "origin", sha + ":" + claimRef("checkout", "2")]));
  const mirror = join(state, "claims/checkout#2.json");
  const local = JSON.stringify({ ...remote, originKey: unwrap(claimOriginKey(git)), originClaimSha: sha });
  writeFileSync(mirror, local);
  const refs = () => unwrap(git.out(["ls-remote", "origin"]));
  const before = refs();
  const ordinary = async (): Promise<string> => { throw Error("must not reach legacy dispatch"); };
  if (request.trim() === "status checkout") {
    const output = await routeClaudeObservation(cwd, ["context", request], ordinary, deps);
    await checkPairedObservations(cwd, deps);
    for (drift of ["selection", "scope", "catalog", "caller", "coverage", "floor"] as const) {
      await assert.rejects(routeClaudeObservation(cwd, ["context", request], ordinary, deps), /writer protection:/);
      if (drift === "caller") writeFileSync(registry, JSON.stringify(session));
      if (drift === "floor") writeFileSync(floorPath, floor);
    }
    assert.equal(readFileSync(floorPath, "utf8"), floor);
    assert.equal(readFileSync(mirror, "utf8"), local);
    assert(!readdirSync(state).some(name => /^(entry-|workspace\.|outbox)/.test(name)));
    assert.equal(refs(), before);
    console.log(output);
    return;
  }
  const input = { cwd, request, generation };
  const read = () => runClaudePairedContext(input, deps);
  const pack = unwrap(await read());
  assert.match(pack, /<spec-pack spec="checkout" mode="resume">/);
  assert.match(pack, /Stage A for Phase 4/);
  assert.match(pack, /### Next chunk: Phase 4/);
  assert.match(pack, /Continue the fourth phase/);
  assert.doesNotMatch(pack, /Picked:|mode="execute"|spec\.ts/);
  assert.equal(captures, 1);
  assert.equal(catalogs, 1);
  assert.equal(await routeClaudePickup(cwd, ["context", request], ordinary, deps), pack);
  await assert.rejects(routeClaudePickup(cwd, ["context", "resume checkout 2"], ordinary, deps), /writer protection:.*outstanding/);
  const blocked = await runClaudePairedContext({ ...input, request: "resume checkout 2" }, deps);
  assert(!blocked.ok && blocked.reason.includes("outstanding"));
  const stale = await runClaudePairedContext({ ...input, generation: crypto.randomUUID() }, deps);
  assert(!stale.ok && stale.reason.includes("writer contract"));
  for (drift of ["selection", "scope", "catalog", "caller", "coverage", "floor"] as const) {
    await assert.rejects(routeClaudePickup(cwd, ["context", request], ordinary, deps), /writer protection:/);
    // Repeat the same transition from its original actor and marker for the direct API.
    if (drift === "caller") writeFileSync(registry, JSON.stringify(session));
    if (drift === "floor") {
      assert.equal(readFileSync(floorPath, "utf8"), "{}");
      writeFileSync(floorPath, floor);
    }
    const result = await read();
    assert(!result.ok && !("value" in result), drift);
    assert(!locked());
    if (drift === "caller") writeFileSync(registry, JSON.stringify(session));
    if (drift === "floor") {
      assert.equal(readFileSync(floorPath, "utf8"), "{}");
      writeFileSync(floorPath, floor);
    }
  }
  assert.equal(readFileSync(floorPath, "utf8"), floor);
  assert.equal(readFileSync(mirror, "utf8"), local);
  assert.deepEqual(readdirSync(join(state, "claims")), ["checkout#2.json"]);
  assert(!readdirSync(state).some(name => /^(entry-|workspace\.|outbox)/.test(name)));
  assert.equal(refs(), before);
  console.log(pack);
}

await check();
process.exit(0);
