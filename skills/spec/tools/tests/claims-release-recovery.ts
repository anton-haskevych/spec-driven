import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { manageClaim, previewClaim, type ManagedClaimDeps } from "../claims/managed";
import { readRelease, recoverRelease, releaseHandoff } from "../claims/release-recovery";
import { claimRef } from "../claims/remote-payload";
import type { Runner } from "../core/run";
import type { HandoffRequest } from "../publish/managed-handoff";
import { RECORD_REF } from "../record/layout";
import { withWorkspaceLease } from "../workspaces/coordination";
import { claimDeps, claimPath, preview, releaseOf, take, target } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";

const branch = "feat/alpha";
const ref = claimRef(target.spec, target.phase);

async function fixture(repo: TestRepo, runner: Runner) {
  const dir = realpathSync(repo.dir);
  const main = repo.git("rev-parse", "main");
  const head = repo.git("rev-parse", "HEAD");
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  for (const name of [ref, RECORD_REF]) origin("update-ref", "-d", name);
  origin("update-ref", "refs/heads/main", main);
  origin("update-ref", "refs/heads/" + branch, head);
  const file = join(dir, claimPath);
  rmSync(file, { force: true });
  const deps = claimDeps(dir, runner);
  const claims: ManagedClaimDeps = { ...deps, async read() {
    const result = await deps.read();
    if (result.ok) result.value.worktrees = result.value.worktrees.map((tree) => ({ ...tree, head, branch }));
    return result;
  } };
  expect(await manageClaim(dir, take, claims)).toEqual({ ok: true, value: "taken" });
  const expected = await preview(dir, claims);
  const request: HandoffRequest = {
    ...target, expected, head, plan: { kind: "files" }, defaultBranch: "main", docs: "branch", note: "continue",
  };
  const local = () => readFileSync(file, "utf8");
  const original = local();
  const recovery = { request, main, board: null };
  const lost = async () => {
    const result = await releaseHandoff(dir, recovery, { ...claims, runner: loseReply(runner) });
    expect(!result.ok && result.reason).toContain("outcome unknown");
    expect(repo.git("ls-remote", "origin", ref)).toBe("");
    expect(local()).toBe(original);
  };
  return { dir, claims, recovery, original, file, local, origin, lost };
}

const loseReply = (runner: Runner): Runner => ({ run(argv, options) {
  const result = runner.run(argv, options);
  return argv[1] === "push" && argv.includes(":" + ref) && !result.code
    ? { code: 1, stdout: "", stderr: "reply lost" } : result;
} });

export function releaseRecoveryChecks(repo: () => TestRepo, runner: Runner) {
  test("lost delete reply keeps the mirror until the original handoff is verified", async () => {
    const { dir, claims, recovery, file, lost } = await fixture(repo(), runner);
    await lost();
    const release = releaseOf(recovery.request.expected);
    expect((await previewClaim(dir, release, claims)).ok).toBe(false);
    expect((await manageClaim(dir, release, claims)).ok).toBe(false);
    const evidence = readRelease(dir, structuredClone(recovery.request), runner);
    if (!evidence.ok) throw Error(evidence.reason);
    expect(evidence.value).toEqual(recovery);
    const writes: string[] = [];
    const checked: Runner = { run(argv, options) {
      if (argv[1] === "push") writes.push(argv.join(" "));
      return runner.run(argv, options);
    } };
    expect(await recoverRelease(dir, evidence.value, { ...claims, runner: checked })).toEqual({ ok: true, value: "released" });
    expect(writes).toEqual([]);
    expect(existsSync(file)).toBe(false);
  }, 30_000);

  test("an absent origin claim without a release attempt never authorizes retirement", async () => {
    const { dir, claims, recovery, original, local, origin } = await fixture(repo(), runner);
    origin("update-ref", "-d", ref);
    expect((await releaseHandoff(dir, recovery, claims)).ok).toBe(false);
    expect(readRelease(dir, recovery.request, runner).ok).toBe(false);
    expect((await recoverRelease(dir, recovery, claims)).ok).toBe(false);
    expect(local()).toBe(original);
  }, 30_000);

  test("release evidence survives a failed final workspace lease check", async () => {
    const { dir, claims, recovery, file } = await fixture(repo(), runner);
    const lock = join(dir, ".git/spec-board/workspace.lock");
    const result = await withWorkspaceLease(dir, runner, async (verifyLease) => {
      const released = await releaseHandoff(dir, recovery, { ...claims, verifyLease });
      expect(released.ok).toBe(true);
      writeFileSync(lock, "replacement");
      return released;
    });
    expect(result.ok).toBe(false);
    expect(readFileSync(lock, "utf8")).toBe("replacement");
    rmSync(lock);
    expect(existsSync(file)).toBe(false);
    expect(readRelease(dir, recovery.request, runner)).toEqual({ ok: true, value: recovery });
  }, 30_000);

  test("replaced, missing or unreadable evidence never permits deleting the surviving mirror", async () => {
    const { dir, claims, recovery, file, local, original, lost } = await fixture(repo(), runner);
    const state = join(dir, ".git/spec-board");
    const before = new Set(readdirSync(state));
    await lost();
    const name = readdirSync(state).find((name) => name.startsWith("release-") && !before.has(name));
    if (!name) throw Error("no durable release evidence");
    const receipt = join(state, name);
    const bytes = readFileSync(receipt, "utf8");
    for (const changed of ["{", bytes.replace(recovery.main, recovery.request.head), undefined]) {
      if (changed) writeFileSync(receipt, changed);
      else rmSync(receipt);
      expect(readRelease(dir, recovery.request, runner).ok).toBe(false);
      expect((await recoverRelease(dir, recovery, claims)).ok).toBe(false);
      expect(local()).toBe(original);
    }
    expect(existsSync(file + ".lock")).toBe(false);
  }, 30_000);

  test("lost release evidence after an acknowledged delete preserves the original mirror", async () => {
    const { dir, claims, recovery, local, original } = await fixture(repo(), runner);
    const state = join(dir, ".git/spec-board");
    const before = new Set(readdirSync(state));
    const interrupted: Runner = { run(argv, options) {
      const result = runner.run(argv, options);
      if (argv[1] === "push" && argv.includes(":" + ref) && !result.code) {
        for (const name of readdirSync(state)) {
          if (name.startsWith("release-") && !before.has(name)) rmSync(join(state, name));
        }
      }
      return result;
    } };
    expect((await releaseHandoff(dir, recovery, { ...claims, runner: interrupted })).ok).toBe(false);
    expect(repo().git("ls-remote", "origin", ref)).toBe("");
    expect(local()).toBe(original);
    expect(readRelease(dir, recovery.request, runner).ok).toBe(false);
  }, 30_000);

  test("changed tips, generation, owner, receipt and late lock races preserve local and origin work", async () => {
    const { dir, claims, recovery, local, original, origin, lost, file } = await fixture(repo(), runner);
    await lost();
    const { request, main } = recovery;
    const { head, expected } = request;
    if (!expected.remote || !expected.local) throw Error("expected a mirror");
    const refuse = async (deps = claims) => expect((await recoverRelease(dir, recovery, deps)).ok).toBe(false);
    for (const [name, sha, restore] of [
      ["refs/heads/" + branch, main, head], ["refs/heads/main", head, main],
      [RECORD_REF, head], [ref, expected.remote.sha],
    ] as const) {
      origin("update-ref", name, sha);
      await refuse();
      expect(origin("rev-parse", name)).toBe(sha);
      if (restore) origin("update-ref", name, restore);
      else origin("update-ref", "-d", name);
    }
    await refuse({ ...claims, holder: { ...claims.holder, host: "other" } });
    await refuse({ ...claims, own: { ...claims.own, id: "another" } });
    await refuse({ ...claims, read: async () => ({ ok: false, reason: "unavailable" }) });
    expect((await recoverRelease(dir, { ...recovery, main: head }, claims)).ok).toBe(false);
    expect((await recoverRelease(dir, { ...recovery, request: { ...request, note: "changed" } }, claims)).ok).toBe(false);
    const newer = JSON.stringify({ ...expected.local.record, claimGeneration: crypto.randomUUID() });
    for (const text of [newer, original + "\n"]) {
      writeFileSync(file, text);
      await refuse();
      expect(local()).toBe(text);
    }
    writeFileSync(file, original);
    for (const replace of [() => origin("update-ref", ref, head), () => writeFileSync(file, newer)]) {
      let replaced = false;
      await refuse({ ...claims, async read() {
        const result = await claims.read();
        if (existsSync(file + ".lock")) {
          replace();
          replaced = true;
        }
        return result;
      } });
      expect(replaced).toBe(true);
      origin("update-ref", "-d", ref);
    }
    expect(local()).toBe(newer);
  }, 30_000);
}
