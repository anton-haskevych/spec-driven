import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { InteractiveTarget } from "../launch/interactive";
import { inspectLaunchInstallation } from "../launch/managed-terminal";
import { pendingInteractiveLaunches, reserveInteractiveLaunch } from "../launch/managed-terminal-state";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { VerifyLease } from "../workspaces/coordination";
import { claudeSource, codexSource } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

test("the terminal uses the selected installed assets at their canonical location", () => {
  const actual = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!actual.ok) throw Error(actual.reason);
  const { root } = actual.value;
  for (const source of [codexSource, claudeSource]) {
    const installed = { source, candidate: actual.value };
    expect(inspectLaunchInstallation(installed)).toEqual({ ok: true,
      value: { ...actual.value, source, skill: join(root, "skills/spec/SKILL.md") } });
    for (const stale of [{ root: root + "/." }, { root: root + "/missing" }, { revision: "sha256:" + "0".repeat(64) }]) {
      expect(inspectLaunchInstallation({ source, candidate: { ...actual.value, ...stale } }).ok).toBeFalse();
    }
  }
});

function target(overrides: Partial<Exclude<InteractiveTarget, { mode: "babysit" }>> = {}): InteractiveTarget {
  return {
    mode: "execute", spec: "alpha", phase: "1", group: "A", branch: "feat/alpha-pr-a",
    cwd: "/trees/alpha", commit: "c".repeat(40),
    installation: { root: "/plugin", skill: "/plugin/skills/spec/SKILL.md", version: "1.0.0",
      revision: "sha256:" + "b".repeat(64), source: codexSource },
    ...overrides,
  };
}

describe("pending interactive launches", () => {
  let tree: Tree;
  let dir: string;
  beforeEach(() => {
    tree = createTree();
    dir = join(tree.root, "interactive");
  });
  afterEach(() => tree.cleanup());
  const held: VerifyLease = () => ({ ok: true, value: true });
  const displaced: VerifyLease = () => ({ ok: false, reason: "lease lost" });

  test("legacy phase targets and distinct PR holds coexist but cannot alias each other", () => {
    const phase = target();
    const pr = { ...target(), mode: "babysit" as const, group: "B", phase: "B", branch: "feat/alpha-pr-b",
      prNumber: 12, hold: true, cwd: "/trees/b" };
    for (const invalid of [{ ...phase, hold: true }, { ...pr, group: "A" }, { ...pr, prNumber: 0 }, { ...pr, phase: "A" }])
      expect(reserveInteractiveLaunch(tree.root, invalid, held).ok).toBeFalse();
    expect(reserveInteractiveLaunch(tree.root, phase, held).ok).toBeTrue();
    expect(reserveInteractiveLaunch(tree.root, pr, held).ok).toBeTrue();
    expect(reserveInteractiveLaunch(tree.root, { ...pr, hold: false }, held).ok).toBeFalse();
    const pending = pendingInteractiveLaunches(tree.root);
    if (!pending.ok) throw Error(pending.reason);
    expect(pending.value.map(r => r.target)).toEqual(expect.arrayContaining([phase, pr]));
  });

  test("another branch, phase, mode or checkout alone cannot bypass a pending start", () => {
    const first = reserveInteractiveLaunch(tree.root, target(), held);
    if (!first.ok) throw Error(first.reason);
    const other = { branch: "feat/beta-pr-a", cwd: "/trees/beta", spec: "beta" };
    for (const change of [{ ...other, spec: "alpha" }, { ...other, branch: "feat/alpha-pr-a" },
      { ...other, cwd: "/trees/alpha" }, { mode: "resume" as const }]) {
      expect(reserveInteractiveLaunch(tree.root, target(change), held).ok).toBeFalse();
    }
    expect(reserveInteractiveLaunch(tree.root, target(other), held).ok).toBeTrue();
    expect(readdirSync(dir)).toHaveLength(2);
    expect(first.value.current().ok).toBeTrue();
  });

  test("the lease must still be held at reservation and while the reply is outstanding", () => {
    expect(reserveInteractiveLaunch(tree.root, target(), displaced).ok).toBeFalse();
    expect(existsSync(dir)).toBeFalse();
    let check = held;
    const first = reserveInteractiveLaunch(tree.root, target(), () => check());
    if (!first.ok) throw Error(first.reason);
    check = displaced;
    expect(first.value.current().ok).toBeFalse();
    expect(readdirSync(dir)).toHaveLength(1);
  });

  test("a replaced record invalidates dispatch and is preserved for reconciliation", () => {
    const first = reserveInteractiveLaunch(tree.root, target(), held);
    if (!first.ok) throw Error(first.reason);
    const file = join(dir, readdirSync(dir)[0]!);
    writeFileSync(file, "damaged");
    expect(first.value.current().ok).toBeFalse();
    expect(reserveInteractiveLaunch(tree.root, target(), held).ok).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe("damaged");
  });

  test("a linked state folder cannot redirect a launch reservation", () => {
    symlinkSync(tree.root, dir);
    expect(reserveInteractiveLaunch(tree.root, target(), held).ok).toBeFalse();
    expect(readdirSync(tree.root)).toEqual(["interactive"]);
  });
});
