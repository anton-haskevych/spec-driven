import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../commands/managed-ownership";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { claimDeps, claimPath, holder, releaseOf, take, target } from "./claims-managed-fixture";
import { claimant, claudeSource } from "./runtime-claim-factories";

interface RemoteFixture {
  dir: string;
  desktop: string;
  runner: Runner;
  tip(): string;
  clear(): void;
}

const ref = claimRef(target.spec, target.phase);
const release = { ...target, action: "release" } as const;
const takeover = { ...target, action: "takeover" } as const;
const writer: OwnershipDeps["verifyWriter"] = (verify) => verify();

export function ownershipChecks(fixture: () => RemoteFixture) {
  test("takeover pins the exact remote generation, displaced release leaves the winner intact", async () => {
    await checkTakeover(fixture());
  }, 20_000);
  test.each(["stable", "advanced"] as const)("lost takeover reply checks the pinned mirror with %s HEAD", async (head) => {
    await checkInterruptedTakeover(fixture(), head);
  }, 30_000);
  test.each(["before push", "after push"])("a writer change %s stops the next effect", async (event) => {
    await checkWriter(fixture(), event);
  }, 10_000);
}

async function checkInterruptedTakeover({ dir, runner, tip, clear }: RemoteFixture, head: "stable" | "advanced") {
  clear();
  const first = { ...claimDeps(dir, runner), verifyWriter: writer };
  expect(await managedOwnership(dir, take, first)).toEqual({ ok: true, value: "taken" });
  const file = join(dir, claimPath);
  const contents = () => readFileSync(file, "utf8");
  const old = JSON.stringify({ ...JSON.parse(contents()), privateField: { preserve: true } });
  writeFileSync(file, old);
  const original = tip();
  let pushes = 0;
  const loseReply: Runner = { run(argv, options) {
    const result = runner.run(argv, options);
    if (argv[1] !== "push") return result;
    pushes++;
    return { code: 1, stdout: "", stderr: "reply lost" };
  } };
  const second = { ...claimDeps(dir, loseReply, true, { ...claimant, source: claudeSource }), verifyWriter: writer };
  const before = await previewOwnership(dir, takeover, second);
  if (!before.ok) throw Error(before.reason);
  const stale = { ...takeover, expected: before.value };
  expect(await managedOwnership(dir, stale, second)).toMatchObject({ ok: false, reason: expect.stringContaining("outcome unknown") });
  const replacement = tip();
  expect(replacement).not.toBe(original);
  const receipt = join(dir, ".git/spec-board", "takeover-" + replacement + ".json");
  const proof = readFileSync(receipt, "utf8");
  expect(contents()).toBe(old);
  expect((await managedOwnership(dir, stale, second)).ok).toBeFalse();
  expect((await managedOwnership(dir, take, second)).ok).toBeFalse();
  expect((await managedOwnership(dir, releaseOf(before.value), first)).ok).toBeFalse();
  const fresh = await previewOwnership(dir, takeover, second);
  if (!fresh.ok) throw Error(fresh.reason);
  const retry = { ...takeover, expected: fresh.value };
  if (head === "advanced") {
    const git = gitAt(dir, runner);
    const originalHead = git.out(["rev-parse", "HEAD"]);
    if (!originalHead.ok) throw Error(originalHead.reason);
    const moving: Runner = { run(argv, options) {
      const result = loseReply.run(argv, options);
      if (argv[1] === "symbolic-ref") git.out(["commit", "--allow-empty", "-m", "advance same branch during recovery"]);
      return result;
    } };
    const result = await managedOwnership(dir, retry, { ...second, runner: moving });
    const moved = git.out(["rev-parse", "HEAD"]);
    if (!moved.ok) throw Error(moved.reason);
    expect(moved.value).not.toBe(originalHead.value);
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("HEAD changed") });
    expect(contents()).toBe(old);
    expect(readFileSync(receipt, "utf8")).toBe(proof);
    expect(tip()).toBe(replacement);
    expect(pushes).toBe(1);
    return;
  }
  for (const deps of [first, { ...second, holder: { ...holder, host: "another" } }]) {
    expect((await managedOwnership(dir, retry, deps)).ok).toBeFalse();
  }
  for (const change of [{ branch: "switched" }, { head: "c".repeat(40) }]) {
    const read: OwnershipDeps["read"] = async () => {
      const result = await second.read();
      if (result.ok) result.value.worktrees = result.value.worktrees.map(tree => ({ ...tree, ...change }));
      return result;
    };
    expect((await managedOwnership(dir, retry, { ...second, read })).ok).toBeFalse();
  }
  writeFileSync(file, old + "\n");
  expect((await managedOwnership(dir, retry, second)).ok).toBeFalse();
  expect(contents()).toBe(old + "\n");
  writeFileSync(file, old);
  writeFileSync(receipt, "{}");
  expect((await managedOwnership(dir, retry, second)).ok).toBeFalse();
  rmSync(receipt);
  expect((await managedOwnership(dir, retry, second)).ok).toBeFalse();
  writeFileSync(receipt, proof);
  const late: Runner = { run(argv, options) {
    const result = loseReply.run(argv, options);
    if (argv[1] === "symbolic-ref") rmSync(receipt);
    return result;
  } };
  expect((await managedOwnership(dir, retry, { ...second, runner: late })).ok).toBeFalse();
  expect(existsSync(receipt)).toBeFalse();
  writeFileSync(receipt, proof);
  expect(contents()).toBe(old);
  expect(await managedOwnership(dir, retry, second)).toEqual({ ok: true, value: "recovered" });
  expect(existsSync(receipt)).toBeFalse();
  expect(pushes).toBe(1);
  expect(tip()).toBe(replacement);
  const current = await previewOwnership(dir, release, second);
  if (!current.ok) throw Error(current.reason);
  expect(current.value.local?.record).toMatchObject({
    privateField: { preserve: true }, originClaimSha: replacement, takenFrom: { ref: claimant },
  });
  expect(current.value.remote?.document.record.privateField).toBeUndefined();
}

async function checkTakeover({ dir, desktop, runner, tip, clear }: RemoteFixture) {
  clear();
  const first = { ...claimDeps(dir, runner), verifyWriter: writer };
  const second = {
    ...claimDeps(desktop, runner, true, { ...claimant, source: claudeSource }),
    holder: { ...holder, host: "desktop" }, verifyWriter: writer,
  };
  expect(await managedOwnership(dir, take, first)).toEqual({ ok: true, value: "taken" });
  const original = await previewOwnership(dir, release, first);
  const preview = await previewOwnership(desktop, takeover, second);
  if (!original.ok || !preview.ok) throw Error("expected both previews");
  expect(preview.value.local).toBeUndefined();
  expect(preview.value.remote?.sha).toBe(tip());
  expect(preview.value.originKey).toBe(original.value.originKey);
  expect((await managedOwnership(desktop, take, second)).ok).toBeFalse();
  const request = { ...takeover, expected: preview.value };
  expect(await managedOwnership(desktop, request, second)).toEqual({ ok: true, value: "taken" });
  const winner = tip();
  expect(winner).not.toBe(original.value.remote?.sha);
  expect((await managedOwnership(desktop, request, second)).ok).toBeFalse();
  expect(await managedOwnership(dir, releaseOf(original.value), first)).toEqual({ ok: true, value: "displaced" });
  expect(existsSync(join(dir, claimPath))).toBeFalse();
  expect(tip()).toBe(winner);
  const current = await previewOwnership(desktop, release, second);
  if (!current.ok) throw Error(current.reason);
  expect(await managedOwnership(desktop, releaseOf(current.value), second)).toEqual({ ok: true, value: "released" });
  expect(tip()).toBe("");
}

async function checkWriter({ dir, runner: isolatedRunner, tip, clear }: RemoteFixture, event: string) {
  clear();
  let changed = false;
  const runner: Runner = { run(argv, options) {
    const result = isolatedRunner.run(argv, options);
    if (event === "before push" && argv[1] === "ls-remote" && argv.includes(ref)) changed = true;
    if (event === "after push" && argv[1] === "push") changed = true;
    return result;
  } };
  const deps: OwnershipDeps = { ...claimDeps(dir, runner), verifyWriter: (verify) =>
    changed ? { ok: false, reason: "writer changed" } : verify() };
  expect((await managedOwnership(dir, take, deps)).ok).toBeFalse();
  expect(changed).toBeTrue();
  expect(existsSync(join(dir, claimPath))).toBeFalse();
  expect(tip() === "").toBe(event === "before push");
  if (event === "after push") {
    expect(await managedOwnership(dir, take, { ...deps, verifyWriter: writer })).toEqual({ ok: true, value: "recovered" });
  }
}
