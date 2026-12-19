import { afterEach, describe, expect, test } from "bun:test";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { createTree, type Tree } from "../tree";
import { importGraph, importScanner, testFilesUnder, TEST_SUFFIX } from "./scan";

let tree: Tree;
afterEach(() => tree?.cleanup());

function project(files: Record<string, string>): string {
  tree = createTree("real-git-scan-");
  for (const [path, text] of Object.entries(files)) tree.write(path, text);
  return tree.root;
}

describe("importScanner", () => {
  test("only completed misses save a shared walk, and only for the same targets", () => {
    const edges = new Map([
      ["first", ["loop"]], ["second", ["loop"]], ["loop", ["tail"]], ["tail", ["loop", "exit"]],
    ]);
    let visits = 0;
    const graph = importGraph(file => {
      if (file === "tail") visits++;
      return edges.get(file) ?? [];
    });
    const targets = ["missing", "other"];
    expect(graph.reaches("first", targets)).toBeFalse();
    expect(graph.reaches("second", targets.reverse())).toBeFalse();
    expect(visits).toBe(1);
    targets[0] = "exit";
    expect(graph.reaches("first", targets)).toBeTrue();
    expect(graph.reaches("tail", targets)).toBeTrue();
    expect(graph.reaches("exit", targets)).toBeFalse();
    expect(graph.reaches("loop", targets)).toBeTrue();
  });

  test("follows helpers to a linked target without leaking it into another boundary", () => {
    const root = project({
      "a.test.ts": 'import { joined } from "./joined";\n',
      "joined.ts": 'import { repo } from "./repo";\nexport const joined = repo;\n',
      "repo.ts": "export const repo = 1;\n",
      "other.ts": "export const other = 2;\n",
    });
    const alias = join(root, "linked.ts");
    symlinkSync(join(root, "repo.ts"), alias);
    const scanner = importScanner(root);
    expect(scanner.reaches(join(root, "a.test.ts"), [alias])).toBe(true);
    expect(scanner.reaches(join(root, "a.test.ts"), [join(root, "other.ts")])).toBe(false);
  });

  test("a type-only import doesn't count", () => {
    const root = project({ "a.test.ts": 'import type { Repo } from "./repo";\n', "repo.ts": "export type Repo = 1;\n" });
    expect(importScanner(root).reaches(join(root, "a.test.ts"), [join(root, "repo.ts")])).toBe(false);
  });

  test("survives shebangs, JSON imports, packages and import cycles", () => {
    const root = project({
      "a.test.ts": 'import data from "./data.json";\nimport { b } from "./b";\nimport { expect } from "bun:test";\n',
      "b.ts": '#!/usr/bin/env bun\nimport { a } from "./c";\nexport const b = a;\n',
      "c.ts": 'import { b } from "./b";\nexport const a = () => import("./la" + "zy");\n',
      "lazy.ts": "export const lazy = 1;",
      "data.json": '{ "key": "value" }\n',
      "repo.ts": "export const repo = 1;\n",
    });
    const scanner = importScanner(root);
    expect(scanner.reaches(join(root, "a.test.ts"), [join(root, "repo.ts")])).toBe(false);
    expect(scanner.reaches(join(root, "a.test.ts"), [join(root, "lazy.ts")])).toBe(true);
  });
});

describe("testFilesUnder", () => {
  test("lists every file bun collects as a test, outside fixtures", () => {
    const root = project({
      "skills/a.test.ts": "",
      "skills/b_test.ts": "",
      "skills/c.spec.tsx": "",
      "skills/d.git.test.ts": "",
      "skills/helper.ts": "",
      "skills/x/fixtures/e.test.ts": "",
    });
    expect(testFilesUnder(join(root, "skills")).map((file) => file.slice(root.length + 1)).sort()).toEqual([
      "skills/a.test.ts",
      "skills/b_test.ts",
      "skills/c.spec.tsx",
      "skills/d.git.test.ts",
    ]);
  });

  test("TEST_SUFFIX tells the .test.ts files from the other suffixes", () => {
    expect(["a.test.ts", "a.git.test.ts", "a_test.ts", "a.spec.ts"].map((name) => TEST_SUFFIX.test(name))).toEqual([true, true, false, false]);
  });
});
