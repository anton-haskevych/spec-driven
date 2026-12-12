import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { systemRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runOwnershipEntry } from "../runtime/codex/ownership-entry";
import { runPairedCleanup, type CleanupApproval, type CleanupRequest } from "../runtime/codex/paired-cleanup";

export type CleanupFixture = Pick<CleanupApproval, "cwd" | "revision" | "codexRoot" | "claudeRoot"> & { path: string };

function unwrap<T>(result: Result<T>) {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

async function check({ cwd, revision, codexRoot, claudeRoot, path }: CleanupFixture) {
  const git = gitAt(cwd, systemRunner);
  const common = join(cwd, ".git");
  const lock = join(common, "spec-board/workspace.lock");
  const pair = { cwd, revision, runtime: "codex", codexRoot, claudeRoot } as const;
  const generation = unwrap(await runOwnershipEntry({ ...pair, operation: { action: "activate", restarted: true } }));
  assert(typeof generation === "string");
  const head = unwrap(git.out(["rev-parse", "HEAD"]));
  const base = { url: unwrap(git.out(["remote", "get-url", "origin"])), branch: "main", head };
  const create = { action: "create", generation, path, branch: "feat/checkout", head, base } as const;
  const request = (operation: CleanupRequest["operation"], entry: CleanupRequest["entry"]): CleanupRequest =>
    ({ cwd, revision, operation, entry });
  const approval = (operation: CleanupRequest["operation"], entry: CleanupRequest["entry"]): CleanupApproval => ({
    ...pair, common, operation, holder: { user: "fixture", host: hostname() },
    own: { source: LOCAL_CODEX, id: "initiator" }, selectionId: "active",
    executionPath: join(codexRoot, "skills", entry, "SKILL.md"),
  });
  function select(entry: string, change?: "resume" | "occupied") {
    writeFileSync(join(homedir(), "turn.json"), JSON.stringify({ entry, change }));
  }
  const run = (input: CleanupRequest, grant?: CleanupApproval) => runPairedCleanup(grant
    ? { ...input, async readApproval() { return { ok: true, value: grant }; } } : input);

  select("spec-status");
  assert.equal((await run(request(create, "spec-execute"))).ok, false);
  select("spec-execute");
  assert.equal((await run(request({ ...create, generation: crypto.randomUUID() }, "spec-execute"))).ok, false);
  assert(!existsSync(path));
  assert.equal(unwrap(await run(request(create, "spec-execute"))), path);
  const reuse = { ...create, action: "reuse" } as const;
  select("spec");
  assert.equal((await run(request(reuse, "spec"))).ok, false);
  assert.equal(unwrap(await run(request(reuse, "spec"), approval(reuse, "spec"))), path);

  unwrap(git.out(["-C", path, "commit", "--allow-empty", "-qm", "published work"]));
  unwrap(git.out(["-C", path, "push", "-q", "origin", "HEAD:main"]));
  const next = unwrap(git.out(["-C", path, "rev-parse", "HEAD"]));
  const prune = { ...create, action: "prune", evidence: "in origin/main", head: next, base: { ...base, head: next } } as const;
  const cleanup = request(prune, "spec-handoff");
  const approved = approval(prune, "spec-handoff");
  select("spec-handoff");
  assert.equal((await run(cleanup)).ok, false);
  for (const change of [{ path: cwd }, { generation: crypto.randomUUID() }, { head }]) {
    assert.equal((await run(cleanup, { ...approved, operation: { ...prune, ...change } })).ok, false);
  }
  assert.equal((await run(cleanup, { ...approved, selectionId: "old" })).ok, false);
  let withdrawn = false;
  assert.equal((await run({ ...cleanup, async readApproval() {
    if (existsSync(lock)) withdrawn = true;
    return withdrawn ? { ok: false, reason: "withdrawn" } : { ok: true, value: approved };
  } })).ok, false);
  assert(withdrawn);
  for (const change of ["resume", "occupied"] as const) {
    select("spec-handoff", change);
    assert.equal((await run(cleanup, approved)).ok, false);
    assert(existsSync(path));
    assert.equal(unwrap(git.out(["rev-parse", create.branch])), next);
    assert(!existsSync(lock));
  }
  select("spec-handoff");
  assert.deepEqual(unwrap(await run(cleanup, approved)), { path, branch: create.branch });
  assert(!existsSync(path));
  assert.equal(unwrap(git.out(["branch", "--list", create.branch])), "");
  assert.equal(unwrap(await runOwnershipEntry({ ...pair, operation: { action: "rollback", generation } })), true);
}

if (import.meta.main) await check(JSON.parse(process.argv[2]!));
