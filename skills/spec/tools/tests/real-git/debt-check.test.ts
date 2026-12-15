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

test("the event tree caps the first lock and subsequent locks, even when a change approves itself", () => {
  const base = fixture(), branch = fixture();
  lock(branch);
  expect(checkTarget(branch.root, base.root).errors).toEqual([]);
  branch.write(helper, 'export function prepare() { inspectCandidate("b"); return inspectCandidate("a"); }');
  lock(branch);
  expect(checkTarget(branch.root, base.root).errors.length).toBeGreaterThan(0);
  lock(base);
  expect(checkTarget(branch.root, base.root).errors.length).toBeGreaterThan(0);
  expect(() => checkTarget(branch.root, branch.root)).toThrow();
  expect(() => checkTarget(branch.root, join(branch.root, "absent"))).toThrow();
  base.write(LOCK, "invalid");
  expect(() => checkTarget(branch.root, base.root)).toThrow();
});

test("only the first lock can replace one recovery matrix with its single-case CLI check", () => {
  const base = fixture(), branch = fixture();
  const file = "skills/spec/tools/tests/codex-recovery-assets.test.ts";
  const helper = 'function cli(...args) { return Bun.spawnSync(args) }';
  const loop = 'for (const args of [["--assets"], ["--recover-writers", "rebind"], ["--recover-writers", "rollback", "--reply"]]) cli(...args);';
  const matrix = `test.each([recovery, "skills/spec/tools/runtime/writer-drained.ts"])("startup names the missing recovery asset %s", file => { ${loop} });`;
  const single = `test("startup names the missing recovery asset", () => { ${loop} });`;
  base.write(file, helper + matrix);
  function errors(source: string) {
    branch.write(file, helper + source);
    lock(branch);
    return checkTarget(branch.root, base.root).errors;
  }
  expect(errors(single)).toEqual([]);
  for (const change of [matrix + single, single + single, single.replace("rebind", "other")])
    expect(errors(change)).not.toHaveLength(0);
  lock(base);
  expect(errors(single)).not.toHaveLength(0);
});

test("scoping the installed review fixture cannot retain or multiply the old cost", () => {
  const base = fixture(), branch = fixture();
  const file = "skills/spec/tools/tests/managed-review-origin-fixture.ts";
  const full = "resultFixture(cwd, runner, head, { plans, commands });";
  const scoped = "resultFixture(cwd, runner, head, { plans, commands, root: tree.reviewRoot });";
  const source = (body: string) => `function resultFixture() { inspectCandidate(root); } function managedResult() { ${body} }`;
  base.write(file, source(full));
  function errors(body: string) {
    branch.write(file, source(body));
    lock(branch);
    return checkTarget(branch.root, base.root).errors;
  }
  expect(errors(scoped)).toEqual([]);
  for (const body of [full + scoped, scoped + scoped, scoped.replace("tree.reviewRoot", "other")])
    expect(errors(body)).not.toHaveLength(0);
  lock(base);
  expect(errors(scoped)).not.toHaveLength(0);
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
  expect(incremental.errors).toEqual(checkTarget(tree.root, fixture().root).errors);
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

test("activation replaces exactly one full restart and its existing delegate only on first adoption", () => {
  const base = fixture(), branch = fixture();
  const old = 'checkInstalledRestart(pilot, home, assets, "host");';
  const activate = 'checkInstalledRestart(pilot, home, assets, "activate");';
  const prior = "checkHostRestart({ cwd, home, bin, sessionId, sessionPath, session, replies, alias, codexRoot });";
  const delegate = "checkHostRestart(host, runtime);";
  function write(tree: Tree, restart: string, call: string) {
    tree.write("skills/spec/tools/tests/native-claim-recovery-fixture.ts", `function checkNativeRecovery(){ ${restart} }`);
    tree.write("skills/spec/tools/tests/installed-restart-fixture.ts",
      `function checkHostRestart(){ Bun.spawn(["bun"]); } function checkInstalledRestart(){ ${call} }`);
  }
  write(base, old, prior);
  function errors(restart: string, call: string) {
    write(branch, restart, call);
    lock(branch);
    return checkTarget(branch.root, base.root).errors;
  }
  expect(errors(activate, delegate)).toEqual([]);
  for (const changed of [activate + old, activate + activate, activate.replace("activate", "other")])
    expect(errors(changed, delegate)).not.toHaveLength(0);
  for (const changed of [prior + delegate, delegate + delegate, delegate.replace("runtime", "other")])
    expect(errors(activate, changed)).not.toHaveLength(0);
  lock(base);
  expect(errors(activate, delegate)).not.toHaveLength(0);
});
