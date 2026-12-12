import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../commands/managed-ownership";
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
  test.each(["before push", "after push"])("a writer change %s stops the next effect", async (event) => {
    await checkWriter(fixture(), event);
  }, 10_000);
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
