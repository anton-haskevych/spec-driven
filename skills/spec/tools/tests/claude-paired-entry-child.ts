import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runClaudePairedEntry, type ClaudePairedDeps, type ClaudePairedEntry } from "../runtime/claude/paired-entry";
import { inspectCandidate } from "../runtime/codex/candidate";
import { installedPair } from "../runtime/codex/ownership-entry";
import { legacyClaudeRef } from "../sessions/own";
import { liveSession } from "./factories";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

async function check() {
  const cwd = process.cwd();
  const home = homedir();
  const claudeRoot = join(import.meta.dir, "../../../..");
  assert.equal(claudeRoot, join(home, "candidate"));
  assert.equal(process.env.GIT_CONFIG_GLOBAL, "/dev/null");
  const codexRoot = join(home, "codex-package");
  const claudeHome = join(home, ".claude");
  const common = join(cwd, ".git");
  const state = join(common, "spec-board");
  const lease = join(state, "workspace.lock");
  const mirror = join(state, "claims/checkout#2.json");
  const locked = () => existsSync(mirror + ".lock");
  const main = join(claudeRoot, "skills/spec/tools/spec.ts");
  const git = gitAt(cwd, systemRunner);
  const assets = unwrap(inspectCandidate(claudeRoot));
  const { version, revision } = assets;
  const sessionId = "namesake";
  const pid = process.ppid;
  const procStart = "Thu Oct  1 22:53:33 2026";
  const registry = join(claudeHome, "sessions/caller.json");
  const session = liveSession({ sessionId, pid, procStart, cwd, status: "busy" });
  mkdirSync(join(claudeHome, "sessions"), { recursive: true });
  writeFileSync(registry, JSON.stringify(session));
  cpSync(claudeRoot, codexRoot, { recursive: true });

  const id = "spec-driven@spec-driven-marketplace";
  const listing = { id, version, enabled: true, scope: "user", installPath: claudeRoot };
  const skill = { pluginId: id, name: "spec-driven:spec", enabled: true, path: join(codexRoot, "skills/spec/SKILL.md") };
  const plugin = { id, name: "spec-driven", installed: true, availability: "AVAILABLE", disabledReason: null };
  const daemon = { status: "running", socketPath: join(home, "fake.sock"), cliVersion: "0.177.1", appServerVersion: "0.177.1" };
  const runner: Runner = { run(argv, options) {
    if (argv[0] === "git") return systemRunner.run(argv, options);
    if (argv[0] === "ps") return { code: 0, stdout: pid + " " + procStart + "\n", stderr: "" };
    return { code: 1, stdout: "", stderr: "unsupported fixture command" };
  } };
  let drift: "process" | "participant" | "catalog" | "scope" | undefined;
  let duringLock: (() => void) | undefined;
  let participant = false;
  let captures = 0, catalogs = 0;
  const deps: ClaudePairedDeps = {
    capture: {
      entry: () => ({ cwd, main, argv: [process.execPath, main, "context", "-"], env: {} }),
      runner, claudeHome, marketplace: { async run() {
        if (existsSync(lease)) captures++;
        const row = locked() && drift === "scope" ? { ...listing, scope: "project", projectPath: cwd } : listing;
        return { code: 0, stdout: JSON.stringify([row]), stderr: "" };
      } },
    },
    managed: {
      env: {}, runner, claudeHome, startDirs: () => new Map(),
      asyncRunner: { async run(argv, options) {
        if (argv[0] === "git") return systemAsyncRunner.run(argv, options);
        if (argv[0] === "codex") return { code: 0, stdout: JSON.stringify(daemon), stderr: "" };
        return { code: 1, stdout: "", stderr: "unsupported fixture command" };
      } },
      async connect() {
        return { ok: true, value: { close() {}, async request(method) {
          if (method === "thread/loaded/list") return { ok: true, value: { data: participant ? [sessionId] : [], nextCursor: null } };
          assert.equal(method, "thread/read");
          return { ok: true, value: { thread: { id: sessionId, cwd, updatedAt: 1794225600, status: { type: "idle" } } } };
        } } };
      },
    },
    codex: { source: LOCAL_CODEX, async request(method) {
      if (method === "skills/list") return { ok: true, value: { data: [{ cwd, skills: [skill], errors: [] }] } };
      if (existsSync(lease)) catalogs++;
      if (locked()) duringLock?.();
      if (locked() && drift === "participant") participant = true;
      if (locked() && drift === "process") writeFileSync(registry, JSON.stringify({ ...session, procStart: "Fri Oct  2 22:53:33 2026" }));
      const plugins = [{ ...plugin, enabled: true, localVersion: locked() && drift === "catalog" ? "0.0.1" : version }];
      return { ok: true, value: { marketplaces: [{ name: "spec-driven-marketplace", plugins }], marketplaceLoadErrors: [] } };
    } },
  };

  const pair = { cwd, runtime: "claude", claudeRoot, codexRoot, revision } as const;
  const generation = crypto.randomUUID();
  const installations = unwrap(installedPair(pair));
  const originKey = unwrap(claimOriginKey(git));
  const floor = JSON.stringify({ schemaVersion: 1, generation, installations, originKey });
  const floorPath = join(state, "writer-floor.json");
  mkdirSync(state, { recursive: true });
  writeFileSync(floorPath, floor);
  const target = { generation, spec: "checkout", phase: "2" };
  const remote = () => unwrap(git.out(["ls-remote", "--refs", "origin", "refs/spec-claims/*"]));
  const preview = { ...target, action: "preview", for: "release" } as const;
  const attempt = (operation: ClaudePairedEntry["operation"], authorizeRelease?: ClaudePairedEntry["authorizeRelease"]) =>
    runClaudePairedEntry({ cwd, operation, authorizeRelease }, deps);

  const previous = { ...session, sessionId: "previous" };
  writeFileSync(registry, JSON.stringify(previous));
  const take = { ...target, action: "take" } as const;
  const selections = new Set<string>();
  const authorizeTake: NonNullable<ClaudePairedEntry["authorizeTake"]> = async scope => {
    assert(existsSync(lease) && !locked());
    assert.deepEqual(scope.receipt.ref, legacyClaudeRef(previous.sessionId));
    assert.deepEqual(scope.operation, take);
    assert.equal(scope.originKey, originKey);
    assert(!selections.has(scope.receipt.selectionId));
    selections.add(scope.receipt.selectionId);
    return { ok: true, value: true };
  };
  assert(!(await attempt(take)).ok);
  drift = "scope";
  assert(!(await runClaudePairedEntry({ cwd, operation: take, authorizeTake }, deps)).ok);
  assert(!existsSync(mirror) && !locked() && !existsSync(lease));
  assert.equal(remote(), "");
  drift = undefined;
  assert.equal(unwrap(await runClaudePairedEntry({ cwd, operation: take, authorizeTake }, deps)), "taken");
  assert.equal(selections.size, 2);
  const original = unwrap(await attempt(preview));
  assert(typeof original === "object" && original.local && original.remote);
  const oldRelease = { ...target, action: "release", expected: original } as const;
  const prior = readFileSync(mirror, "utf8");
  const priorRef = remote();

  writeFileSync(registry, JSON.stringify(session));
  let unexpected = 0;
  const unexpectedApproval = async () => { unexpected++; return { ok: true, value: true } as const; };
  assert(!(await runClaudePairedEntry({ cwd, operation: take, authorizeTake: unexpectedApproval }, deps)).ok);
  assert(!(await attempt(oldRelease, unexpectedApproval)).ok);
  const held = unwrap(await attempt({ ...preview, for: "takeover" }));
  assert.deepEqual(held, original);
  const takeover = { ...target, action: "takeover", expected: held } as const;
  const replace = (authorizeTakeover: ClaudePairedEntry["authorizeTakeover"], operation = takeover) =>
    runClaudePairedEntry({ cwd, operation, authorizeTakeover }, deps);
  assert(!(await attempt(takeover, unexpectedApproval)).ok);
  assert(!(await replace(async () => ({ ok: false, reason: "declined" }))).ok);
  assert(!(await replace(async scope => {
    scope.receipt.selectionId = "stale";
    return { ok: true, value: true };
  })).ok);
  const staleOwner = { ...original.remote, holder: { ...original.remote.holder, user: "other" } };
  assert(!(await replace(unexpectedApproval, { ...takeover, expected: { ...original, remote: staleOwner } })).ok);
  assert(!(await replace(unexpectedApproval, { ...takeover, generation: crypto.randomUUID() })).ok);
  assert.equal(unexpected, 0);
  const authorizeTakeover: NonNullable<ClaudePairedEntry["authorizeTakeover"]> = async scope => {
    assert(existsSync(lease) && !locked());
    assert.deepEqual(scope.receipt.ref, legacyClaudeRef(sessionId));
    assert.deepEqual(scope.holder, original.remote?.holder);
    assert.equal(scope.codexRoot, codexRoot);
    assert.equal(scope.originKey, originKey);
    assert.deepEqual(scope.operation, takeover);
    assert(!selections.has(scope.receipt.selectionId));
    selections.add(scope.receipt.selectionId);
    return { ok: true, value: true };
  };
  drift = "catalog";
  assert(!(await replace(authorizeTakeover)).ok);
  drift = undefined;
  duringLock = () => writeFileSync(floorPath, floor.replace(generation, crypto.randomUUID()));
  assert(!(await replace(authorizeTakeover)).ok);
  assert.notEqual(readFileSync(floorPath, "utf8"), floor);
  duringLock = undefined;
  writeFileSync(floorPath, floor);
  assert.equal(readFileSync(mirror, "utf8"), prior);
  assert.equal(remote(), priorRef);
  assert.equal(unwrap(await replace(authorizeTakeover)), "taken");
  assert.equal(selections.size, 5);
  const before = remote();
  assert(before && before !== priorRef);
  const local = readFileSync(mirror, "utf8");
  writeFileSync(registry, JSON.stringify(previous));
  assert(!(await attempt(oldRelease, unexpectedApproval)).ok);
  assert(!(await replace(unexpectedApproval)).ok);
  assert.equal(unexpected, 0);
  assert.equal(readFileSync(mirror, "utf8"), local);
  assert.equal(remote(), before);
  writeFileSync(registry, JSON.stringify(session));
  captures = catalogs = 0;
  const wrong = await attempt({ ...preview, generation: crypto.randomUUID() });
  assert(!wrong.ok && wrong.reason.includes("writer contract"));
  assert.equal(captures, 0);
  participant = true;
  assert.equal((await attempt(preview)).ok, false);
  participant = false;
  const expected = unwrap(await attempt(preview));
  assert(typeof expected === "object" && expected.local && expected.remote);
  assert.deepEqual(expected.local.claim.ref, legacyClaudeRef(sessionId));
  assert.deepEqual(expected.local.claim.takenFrom, original.local.claim.ref);
  assert.notEqual(expected.remote.document.record.claimGeneration, original.remote.document.record.claimGeneration);
  assert.equal(captures, 1);
  assert.equal(catalogs, 1);

  const release = { ...target, action: "release", expected } as const;
  let approvals = 0;
  const approve: NonNullable<ClaudePairedEntry["authorizeRelease"]> = async scope => {
    assert(existsSync(lease));
    assert.equal(scope.receipt.kind, "claude-entry");
    assert.deepEqual(scope.receipt.assetsAtEntry, assets);
    assert.equal(scope.receipt.pid, pid);
    assert.equal(scope.codexRoot, codexRoot);
    assert.deepEqual(scope.operation, release);
    approvals++;
    return { ok: true, value: true };
  };
  assert.equal((await attempt(release)).ok, false);
  assert.equal((await attempt(release, async () => ({ ok: false, reason: "declined" }))).ok, false);
  assert.equal((await attempt(release, async scope => {
    scope.operation.phase = "3";
    return { ok: true, value: true };
  })).ok, false);
  const stale = structuredClone(release);
  stale.expected.originKey = "wrong";
  assert.equal((await attempt(stale, approve)).ok, false);
  assert.equal((await attempt({ ...release, generation: crypto.randomUUID() }, approve)).ok, false);
  assert.equal(approvals, 0);
  for (drift of ["scope", "catalog", "participant", "process"] as const) {
    const result = await attempt(release, approve);
    assert.equal(result.ok, false, drift);
    assert(!existsSync(lease) && !locked());
    assert.equal(readFileSync(mirror, "utf8"), local);
    assert.equal(remote(), before);
    participant = false;
    writeFileSync(registry, JSON.stringify(session));
  }
  assert.equal(approvals, 4);
  drift = undefined;
  const bare = gitAt(join(cwd, "../origin.git"), systemRunner);
  const ref = claimRef(target.spec, target.phase);
  const oldSha = original.remote.sha;
  const newSha = expected.remote.sha;
  duringLock = () => unwrap(bare.out(["update-ref", ref, oldSha, newSha]));
  assert(!(await attempt(release, approve)).ok);
  duringLock = undefined;
  assert.equal(remote(), priorRef);
  assert.equal(readFileSync(mirror, "utf8"), local);
  unwrap(bare.out(["update-ref", ref, newSha, oldSha]));
  captures = catalogs = 0;
  assert.equal(unwrap(await attempt(release, approve)), "released");
  assert.equal(approvals, 6);
  assert.equal(captures, 3);
  assert.equal(catalogs, 3);
  assert(!existsSync(mirror) && !existsSync(lease) && !locked());
  assert.equal(remote(), "");
  assert.equal(readFileSync(join(state, "writer-floor.json"), "utf8"), floor);
}

if (import.meta.main) await check();
