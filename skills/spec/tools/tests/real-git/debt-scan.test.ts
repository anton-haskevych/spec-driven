import { afterEach, expect, test } from "bun:test";
import { createTree, type Tree } from "../tree";
import { scanAffected, scanDebt } from "./debt-scan";

const trees: Tree[] = [];
afterEach(() => { for (const tree of trees.splice(0)) tree.cleanup(); });
const dir = "skills/spec/tools/tests/";
const entry = dir + "example.git.test.ts";
function project(text: string) {
  const tree = createTree();
  trees.push(tree);
  tree.write(entry, text);
  return tree;
}

test("an unchanged caller gains and loses a charge when an imported wrapper starts and stops creating a repo", () => {
  const tree = project('import * as setups from "./a"; test("reads", () => setups.prepare());');
  const helper = dir + "b.ts";
  tree.write(dir + "a.ts", 'import { fresh as use } from "./b"; export function prepare() { return use(); }');
  tree.write(dir + "types.test.ts", 'import type { Input } from "./b";');
  tree.write(dir + "independent.test.ts", 'test("unrelated", () => joinedRepo());');
  for (const expensive of [false, true, false]) {
    tree.write(helper, '#!/usr/bin/env bun\nimport "./a"; export function fresh() { return ' + (expensive ? 'repoWithOrigin("a")' : 'fake()') + '; }');
    const { paths, findings } = scanAffected(tree.root, [helper]);
    expect(paths).toEqual([dir + "a.ts", helper, entry]);
    expect(findings).toEqual(scanDebt(tree.root).filter(row => paths.includes(row.path)));
    expect(findings.map(row => row.rule)).toEqual(expensive ? ["helper", "repo", "helper"] : []);
    for (const { tests } of findings) expect(tests).toEqual([entry]);
  }
});

test("operation identity follows setup arguments, consuming hook, matrix and loop, ignoring trivia, callback and local names", () => {
  const tree = project("");
  const key = (text: string) => {
    tree.write(entry, text);
    const keys = scanDebt(tree.root).filter(row => row.blocking).map(row => row.key);
    expect(keys).toHaveLength(1);
    return keys[0];
  };
  const body = 'const work = dir; checkInstalledRestart(work, "x", () => first());';
  const before = key("beforeAll(() => {" + body + "});");
  expect(key("\nbeforeAll(() => { /* note */ " + body.replaceAll("work", "cwd").replace("first", "other") + "});")).toBe(before);
  expect(key("beforeEach(() => {" + body + "});")).not.toBe(before);
  expect(key("beforeAll(() => {" + body.replace('"x"', '"y"') + "});")).not.toBe(before);
  expect(key('test.each([1])("works", () => {' + body + "});")).not.toBe(key('test.each([1, 2])("works", () => {' + body + "});"));
  expect(key("for (let i=0; i<2; ++i) {" + body + "}")).not.toBe(key("for (let i=0; i<3; ++i) {" + body + "}"));
});

test("executable fixtures reveal aliases, literal delays and disabled cases without charging snippets or short yields", () => {
  const tree = project('const source = "Bun.spawn()"; // test.only("not code")');
  tree.write(dir + "fixtures/runtime-2.51.0/old.ts", 'test.skip("frozen");');
  tree.write(dir + "fixtures/run.tsx", `
    import { inspectCandidate as check } from "../candidate";
    const {spawn: start} = Bun;
    const source = <View label="joinedRepo()" />;
    start(["git"]); Bun["spawnSync"](["bun"]); Bun[which]();
    check("a"); ctx["inspectCandidate"](path); copyCandidateFiles("b");
    test["skip"]("disabled", () => {}); it.only("focused", () => {}); test.todo("later");
    Bun.sleep(0); Bun.sleep(25); Bun.sleep(1_000); hooks.emptyReadDelay = 8000;
    numberedApproval(); inspectNumberedPair();
  `);
  const rows = scanDebt(tree.root);
  expect(rows.filter(r => r.blocking).map(r => r.rule)).toEqual([
    "process", "process", "inspection", "inspection", "copy", "disabled", "disabled", "disabled",
    "wait", "wait", "launch", "launch",
  ]);
  expect(rows.filter(r => !r.blocking).map(r => r.rule)).toEqual(["ambiguous", "wait"]);
});

test("a syntax gap is visible even when the parser also recovers valid calls", () => {
  const tree = project("joinedRepo(); const broken = ;");
  const rows = scanDebt(tree.root);
  expect(rows.some(row => row.rule === "syntax" && row.blocking)).toBeTrue();
  expect(rows.some(row => row.rule === "repo")).toBeTrue();
});
