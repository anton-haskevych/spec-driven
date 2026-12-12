import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { systemRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { OwnershipEntryRequest } from "../runtime/codex/ownership-entry";
import { runPairedOwnership, runPairedWorkspace, type PairedOperationsPort } from "../runtime/codex/paired-operations";
import type { WorkspaceEntryRequest } from "../runtime/codex/workspace-entry";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { liveSession } from "./factories";

interface Input extends Pick<OwnershipEntryRequest, "cwd" | "claudeRoot" | "codexRoot" | "revision"> {
  version: string;
  path: string;
  base: WorkspaceEntryRequest["operation"]["base"];
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

export async function check({ cwd, revision, codexRoot, claudeRoot, version, path, base }: Input) {
  const git = gitAt(cwd, systemRunner);
  const expectedOwn = { source: LOCAL_CODEX, id: "namesake" };
  const input = { cwd, revision, runtime: "codex", expectedOwn } as const;
  const state = join(cwd, ".git/spec-board");
  const floor = join(state, "writer-floor.json");
  const mirror = join(state, "claims/checkout#2.json");
  const activate = { action: "activate", restarted: true } as const;
  const port: PairedOperationsPort = {
    async readHost(_, source) {
      const caller = source.runtime === "codex";
      const root = caller ? codexRoot : claudeRoot;
      return { ok: true, value: { source, cwd, state: "complete",
        installations: [{ id: "spec-driven@fixture", root, enabled: true, version }],
        sessions: caller ? [{ ref: expectedOwn, cwd, loaded: [
          { kind: "codex-skill", path: join(root, "skills/spec/SKILL.md"), revisionAtLoad: revision },
        ] }] : [],
      } };
    },
  };
  type Ownership = OwnershipEntryRequest["operation"];
  type Workspace = WorkspaceEntryRequest["operation"];
  const approve = (operation: Ownership | Workspace): PairedOperationsPort => ({
    ...port,
    async authorize(scope) {
      assert.deepEqual(scope.own, expectedOwn);
      assert.equal(scope.cwd, cwd);
      assert.equal(scope.common, join(cwd, ".git"));
      assert.equal(scope.claudeRoot, claudeRoot);
      assert.equal(scope.codexRoot, codexRoot);
      assert.equal(scope.revision, revision);
      assert.deepEqual(scope.operation, operation);
      return { ok: true, value: true };
    },
  });
  const ownership = (operation: Ownership, authority = port) => runPairedOwnership({ ...input, operation }, authority);
  const workspace = (operation: Workspace, authority = port) => runPairedWorkspace({ ...input, operation }, authority);
  assert.equal((await ownership(activate)).ok, false);
  assert.equal((await ownership(activate, { ...port, async authorize() { return { ok: false, reason: "declined" }; } })).ok, false);
  assert.equal((await runPairedOwnership({ ...input, operation: activate, revision: "stale" }, approve(activate))).ok, false);
  const namesake = { ...expectedOwn, source: CLAUDE_CODE_SOURCE };
  const lock = join(state, "workspace.lock");
  const registry = join(homedir(), ".claude/sessions/chat.json");
  function resume(authority: PairedOperationsPort, dir: string, at = 3, writer = false): PairedOperationsPort {
    let reads = 0;
    return { ...authority, async readHost(root, source, signal) {
      const result = await authority.readHost(root, source, signal);
      if (source.runtime === "claude" && result.ok && existsSync(lock) && ++reads >= at) {
        writeFileSync(registry, JSON.stringify(liveSession({ sessionId: namesake.id, pid: 2147483646, cwd: dir,
          procStart: "Thu Oct  1 22:53:33 2026" })));
        result.value.sessions = [{ ref: namesake, cwd: dir, loaded: writer
          ? [{ kind: "claude-init", path: claudeRoot, revisionAtLoad: revision }] : "not-participating" }];
      }
      return result;
    } };
  }
  assert.equal((await runPairedOwnership({ ...input, operation: activate, expectedOwn: namesake }, approve(activate))).ok, false);
  assert.equal((await ownership(activate, { ...port, async authorize() {
    process.env.CODEX_THREAD_ID = "other";
    return { ok: true, value: true };
  } })).ok, false);
  process.env.CODEX_THREAD_ID = expectedOwn.id;
  assert(!existsSync(floor));

  const generation = unwrap(await ownership(activate, approve(activate)));
  assert(typeof generation === "string");
  const phase = { generation, spec: "checkout", phase: "2" };
  const take = { ...phase, action: "take" } as const;
  const drift = (authority: PairedOperationsPort, lock: string): PairedOperationsPort => ({
    ...authority,
    async readHost(dir, source, signal) {
      const observed = await port.readHost(dir, source, signal);
      if (observed.ok && existsSync(lock)) observed.value.state = "partial";
      return observed;
    },
  });
  assert.equal((await ownership(take, drift(port, mirror + ".lock"))).ok, false);
  const replaced = mirror + ".lock";
  const token = crypto.randomUUID();
  const interrupted = await ownership(take, { async readHost(dir, source, signal) {
    if (existsSync(replaced)) writeFileSync(replaced, token);
    return port.readHost(dir, source, signal);
  } });
  assert.equal(interrupted.ok, false);
  assert.equal(readFileSync(replaced, "utf8"), token);
  rmSync(replaced);
  assert(!existsSync(mirror));
  assert.equal(unwrap(git.out(["ls-remote", "--refs", "origin", "refs/spec-claims/*"])), "");
  assert.equal(unwrap(await ownership(take, resume(port, homedir(), 2))), "taken");
  rmSync(registry);
  const expected = unwrap(await ownership({ ...phase, action: "preview", for: "takeover" }));
  assert(typeof expected === "object" && expected.remote);
  const takeover = { ...phase, action: "takeover", expected } as const;
  const original = readFileSync(mirror, "utf8");
  assert.equal((await ownership(takeover)).ok, false);
  assert.equal(readFileSync(mirror, "utf8"), original);
  assert.equal(unwrap(await ownership(takeover, approve(takeover))), "already-yours");
  const rollback = { generation, action: "rollback" } as const;
  assert.equal((await ownership(rollback, approve(rollback))).ok, false);
  assert.equal(unwrap(await ownership({ ...phase, action: "release", expected })), "released");

  const create = { action: "create", path, branch: "feat/checkout", base, head: base.head, generation } as const;
  assert.equal((await workspace(create, resume(port, cwd, 3, true))).ok, false);
  assert(!existsSync(path));
  rmSync(registry);
  assert.equal(unwrap(await workspace(create)), path);
  const occupied = { ok: false, reason: "session occupies this workspace" };
  assert.deepEqual(await workspace({ ...create, action: "reuse" }, resume(port, path)), occupied);
  rmSync(registry);
  assert.equal(unwrap(await workspace({ ...create, action: "reuse" })), path);
  unwrap(git.out(["-C", path, "commit", "--allow-empty", "-qm", "published work"]));
  unwrap(git.out(["-C", path, "push", "-q", "origin", "HEAD:main"]));
  const head = unwrap(git.out(["-C", path, "rev-parse", "HEAD"]));
  const prune = { ...create, action: "prune", evidence: "in origin/main", head, base: { ...base, head } } as const;
  assert.equal((await workspace(prune)).ok, false);
  assert.equal((await workspace(prune, drift(approve(prune), lock))).ok, false);
  assert.deepEqual(await workspace(prune, resume(approve(prune), path)), occupied);
  rmSync(registry);
  assert(existsSync(path));
  assert.equal(unwrap(git.out(["rev-parse", create.branch])), head);
  assert.deepEqual(unwrap(await workspace(prune, approve(prune))), { path, branch: create.branch });
  const before = readFileSync(floor, "utf8");
  assert.equal((await ownership(rollback)).ok, false);
  assert.deepEqual(await ownership(rollback, resume(approve(rollback), cwd)),
    { ok: false, reason: "drain project sessions before rollback" });
  rmSync(registry);
  assert.equal(readFileSync(floor, "utf8"), before);
  assert.equal(unwrap(await ownership(rollback, approve(rollback))), true);
}
