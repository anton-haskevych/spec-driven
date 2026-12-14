import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withWorkspaceLease, withWorkspaceReadLease, type VerifyLease } from "../workspaces/coordination";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("workspace-lease-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const runner = gitStub({ commonDir: tree.root });
  const lock = join(tree.root, "spec-board", "workspace.lock");
  return { runner, lock };
}

test("parallel and nested callers cannot steal an older lease, even across linked paths", async () => {
  const { runner, lock } = fixture();
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const owner = withWorkspaceLease("/here", runner, async (verifyLease) => {
    entered.resolve();
    await resume.promise;
    expect((await withWorkspaceLease("/here", runner, async () => { throw Error("nested"); })).ok).toBeFalse();
    return verifyLease();
  });
  await entered.promise;
  utimesSync(lock, 0, 0);
  const other = await withWorkspaceLease("/linked", runner, async () => { throw Error("duplicate entry"); });
  expect(other.ok).toBeFalse();
  resume.resolve();
  expect((await owner).ok).toBeTrue();
});

test("a stale generation cannot verify or release a replacement", async () => {
  const { runner, lock } = fixture();
  const result = await withWorkspaceLease("/here", runner, async (verifyLease) => {
    writeFileSync(lock, "replacement");
    expect(verifyLease().ok).toBeFalse();
    return { ok: true, value: "stale" };
  });
  expect(result.ok).toBeFalse();
  if (!result.ok) expect(result.reason).toContain("changed");
  expect(readFileSync(lock, "utf8")).toBe("replacement");
});

test("a verifier cannot escape, even if the original token reappears", async () => {
  const { runner, lock } = fixture();
  const result = await withWorkspaceLease("/here", runner, async (verifyLease) => ({
    ok: true, value: { verifyLease, first: readFileSync(lock, "utf8") },
  }));
  if (!result.ok) throw Error(result.reason);
  const { first, verifyLease } = result.value;
  expect(verifyLease().ok).toBeFalse();
  await withWorkspaceLease("/here", runner, async (next) => {
    expect(readFileSync(lock, "utf8")).not.toBe(first);
    expect(verifyLease().ok).toBeFalse();
    return next();
  });
  writeFileSync(lock, first);
  expect(verifyLease().ok).toBeFalse();
});

test("failed release revokes the verifier even if compare-and-remove is unavailable", async () => {
  const { runner, lock } = fixture();
  const captured: VerifyLease[] = [];
  const result = await withWorkspaceLease("/here", runner, async (verifyLease) => {
    mkdirSync(lock + ".lock");
    captured.push(verifyLease);
    return verifyLease();
  });
  expect(result.ok).toBeFalse();
  expect(captured[0]?.().ok).toBeFalse();
});

test("throwing actions unwind safely and symlinked state is refused", async () => {
  const { runner } = fixture();
  await expect(withWorkspaceLease("/here", runner, async () => { throw Error("cancelled"); })).rejects.toThrow("cancelled");
  expect((await withWorkspaceLease("/here", runner, async (verifyLease) => verifyLease())).ok).toBeTrue();
  mkdirSync(join(tree.root, "other"));
  symlinkSync(tree.root, join(tree.root, "other", "spec-board"));
  const other = gitStub({ commonDir: join(tree.root, "other") });
  expect((await withWorkspaceLease("/other", other, async () => { throw Error("unsafe"); })).ok).toBeFalse();
});

test("a crew reader waits only for acquisition and never repeats an entered callback", async () => {
  const { runner } = fixture();
  let calls = 0;
  const release = Promise.withResolvers<void>();
  const owner = withWorkspaceLease("/owner", runner, async verify => {
    await release.promise;
    return verify();
  });
  const reader = withWorkspaceReadLease("/reader", runner, async verify => {
    calls++;
    expect(verify().ok).toBeTrue();
    return withWorkspaceLease("/nested", runner, async () => { throw Error("reentered"); });
  });
  expect(calls).toBe(0);
  release.resolve();
  expect((await owner).ok).toBeTrue();
  expect((await reader).ok).toBeFalse();
  expect(calls).toBe(1);
});
