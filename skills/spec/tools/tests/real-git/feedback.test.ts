import { afterEach, beforeEach, expect, test } from "bun:test";
import { unlinkSync } from "node:fs";
import { createTree, type Tree } from "../tree";
import { LOCK } from "./debt-check";
import { selectFeedback } from "./feedback";
import { lastPass, rememberPass, snapshot } from "./test-inputs";

let tree: Tree;
beforeEach(() => {
  tree = createTree("affected-");
  tree.write(LOCK, '{"version":1,"entries":[]}');
  tree.write("skills/code.ts", "export const x = 1");
  tree.write("skills/shared.ts", 'export {x} from "./code"');
  tree.write("skills/consumer.test.ts", 'import {x} from "./shared"');
  tree.write("skills/real.git.test.ts", 'import {x} from "./code"');
});
afterEach(() => tree.cleanup());

test("follows indirect callers and carries real Git impact through later fast passes", () => {
  const before = snapshot(tree.root);
  tree.write("skills/code.ts", "export const x = 2");
  const next = snapshot(tree.root);
  const result = selectFeedback(tree.root, before, next);
  expect(result.selected).toEqual(["skills/consumer.test.ts"]);
  expect(result.git).toEqual(["skills/real.git.test.ts"]);
  if (!result.git) throw Error("Expected Git impact");
  rememberPass(tree.root, next, result.git);
  tree.write("skills/new.test.ts", 'import {x} from "./code"');
  const current = snapshot(tree.root);
  expect(selectFeedback(tree.root, lastPass(tree.root)?.inputs, current).selected).toEqual(["skills/new.test.ts"]);
  rememberPass(tree.root, current, []);
  expect(lastPass(tree.root)?.owed).toEqual(["skills/real.git.test.ts"]);
  unlinkSync(tree.root + "/skills/real.git.test.ts");
  rememberPass(tree.root, snapshot(tree.root), []);
  expect(lastPass(tree.root)?.owed).toEqual([]);
});

test("a cold or invalidated baseline cannot select unrelated tests", () => {
  const before = snapshot(tree.root);
  expect(selectFeedback(tree.root, undefined, before).selected).toBeUndefined();
  expect(selectFeedback(tree.root, before, before).selected).toBeUndefined();
  tree.write("skills/orphan.ts", "export const unused = true;");
  expect(selectFeedback(tree.root, before, snapshot(tree.root)).untested).toEqual(["skills/orphan.ts"]);
  unlinkSync(tree.root + "/skills/shared.ts");
  expect(selectFeedback(tree.root, before, snapshot(tree.root)).reason).toContain("Removed");
});

test("import text is inert, but computed loads and launcher edits keep known tests and mark coverage incomplete", () => {
  const before = snapshot(tree.root);
  const source = 'export const script = "await import(process.argv[1])"; // require(path)\n';
  tree.write("skills/code.ts", source + 'import(/* label */ "./shared")');
  const select = () => selectFeedback(tree.root, before, snapshot(tree.root));
  expect(select().unknown).toEqual([]);
  for (const edit of ['import("./" + name)', 'require(path)', 'require.resolve("./missing")', 'import "./missing"',
    'Bun.spawn(["bun", "-e", script])', 'import { spawn as run } from "bun"; run(args)']) {
    tree.write("skills/code.ts", source + edit);
    const plan = select();
    expect(plan.unknown).toEqual(["skills/code.ts"]);
    expect(plan.selected).toEqual(["skills/consumer.test.ts"]);
    expect(plan.git).toEqual(["skills/real.git.test.ts"]);
  }
});

test("an unknown file cannot hide a different change or its Git impact", () => {
  const before = snapshot(tree.root);
  tree.write("skills/code.ts", "export const x = 4;");
  tree.write("skills/orphan.ts", "import(somePath)");
  const plan = selectFeedback(tree.root, before, snapshot(tree.root));
  expect(plan.selected).toEqual(["skills/consumer.test.ts"]);
  expect(plan.git).toEqual(["skills/real.git.test.ts"]);
  expect(plan.unknown).toEqual(["skills/orphan.ts"]);
});

test("a broad change keeps the edited test first and reports the entire remainder", () => {
  const before = snapshot(tree.root);
  for (let i = 0; i < 10; i++) tree.write("skills/" + i + ".test.ts", 'import {x} from "./code"');
  const baseline = snapshot(tree.root);
  tree.write("skills/code.ts", "export const x = 3");
  tree.write("skills/consumer.test.ts", 'import {x} from "./shared"; console.log(x)');
  const result = selectFeedback(tree.root, baseline, snapshot(tree.root));
  expect(result.selected?.[0]).toBe("skills/consumer.test.ts");
  expect(result.selected).toHaveLength(8);
  expect(result.deferred).toHaveLength(3);
  tree.write("skills/spec/tools/tests/real-git/scan.ts", "export {}");
  const partial = selectFeedback(tree.root, baseline, snapshot(tree.root));
  expect(partial.unknown).toContain("skills/spec/tools/tests/real-git/scan.ts");
  expect(partial.selected).toHaveLength(8);
  tree.write("bunfig.toml", "[test]");
  expect(selectFeedback(tree.root, before, snapshot(tree.root)).selected).toBeUndefined();
});
