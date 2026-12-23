import { afterEach, expect, test } from "bun:test";
import { readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { createTree, type Tree } from "../tree";
import { checkLocal, checkTarget, LOCK } from "./debt-check";
import { debtLock, formatLock } from "./debt-lock";
import { scanDebt } from "./debt-scan";

const helper = "skills/spec/tools/tests/helper.ts";
const testFile = "skills/spec/tools/tests/real-git-allowlist.test.ts";
const trees: Tree[] = [];
afterEach(() => { for (const tree of trees.splice(0)) tree.cleanup(); });

function fixture() {
  const tree = createTree();
  trees.push(tree);
  tree.write(helper, 'export function prepare() { return inspectCandidate("a"); }');
  tree.write(testFile, 'import {prepare} from "./helper"; test("uses helper", () => prepare());');
  return tree;
}

function lock(tree: Tree) {
  const value = debtLock(scanDebt(tree.root));
  expect(value.entries.length).toBeGreaterThan(0);
  tree.write(LOCK, formatLock(value));
}

test("the target's lock caps every later lock, even when a change approves itself", () => {
  const base = fixture(), branch = fixture();
  expect(() => checkTarget(branch.root, base.root)).toThrow();
  lock(base);
  lock(branch);
  expect(checkTarget(branch.root, base.root).errors).toEqual([]);
  branch.write(helper, 'export function prepare() { inspectCandidate("b"); return inspectCandidate("a"); }');
  lock(branch);
  expect(checkTarget(branch.root, base.root).errors.length).toBeGreaterThan(0);
  expect(() => checkTarget(branch.root, branch.root)).toThrow();
  expect(() => checkTarget(branch.root, join(branch.root, "absent"))).toThrow();
  base.write(LOCK, "invalid");
  expect(() => checkTarget(branch.root, base.root)).toThrow();
});

test("an unchanged caller is checked when its helper changes, even after a rejected run", () => {
  const tree = fixture();
  lock(tree);
  const original = readFileSync(join(tree.root, LOCK), "utf8");
  expect(checkLocal(tree.root).errors).toEqual([]);
  expect(checkLocal(tree.root).paths).toEqual([]);
  tree.write(helper, 'export function prepare() { return inspectCandidate("b"); }');
  const incremental = checkLocal(tree.root);
  expect(incremental.paths).toContain(testFile);
  expect(incremental.errors.length).toBeGreaterThan(0);
  const trusted = fixture();
  lock(trusted);
  expect(checkTarget(tree.root, trusted.root).errors).toEqual(expect.arrayContaining(incremental.errors));
  expect(checkLocal(tree.root).errors).toEqual(incremental.errors);
  expect(readFileSync(join(tree.root, LOCK), "utf8")).toBe(original);
  tree.write(helper, 'export function prepare() { return inspectCandidate("a"); }');
  tree.write("bunfig.toml", "[test]");
  expect(checkLocal(tree.root).paths).toBeUndefined();
  tree.write(LOCK, formatLock(debtLock([])));
  expect(checkLocal(tree.root).errors.length).toBeGreaterThan(0);
  tree.write(LOCK, original);
  unlinkSync(join(tree.root, helper));
  expect(checkLocal(tree.root).errors.length).toBeGreaterThan(0);
});
