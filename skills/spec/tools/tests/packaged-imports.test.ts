import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join, relative } from "node:path";
import { createTree } from "./tree";

function packageLeaks(root: string): string[] {
  const files = [...new Bun.Glob("skills/**/*").scanSync({ cwd: root })];
  const assets = new Set(files.filter(file => !file.includes("/tests/")));
  const scanners = { ts: new Bun.Transpiler({ loader: "ts" }), tsx: new Bun.Transpiler({ loader: "tsx" }) };
  const leaks: string[] = [];
  for (const file of assets) {
    if (!/\.(?:[cm]?[jt]s|[jt]sx)$/.test(file)) continue;
    const scanner = file.endsWith("x") ? scanners.tsx : scanners.ts;
    const source = readFileSync(join(root, file), "utf8").replace(/^#!.*/, "");
    const imports = [...scanner.scanImports(source), ...scanner.scan(source).imports];
    for (const path of new Set(imports.map(edge => edge.path))) {
      if (isBuiltin(path) && path !== "bun:test" && path !== "node:test") continue;
      if (!path.startsWith(".") || !assets.has(relative(root, Bun.resolveSync(path, join(root, dirname(file)))))) {
        leaks.push(file + " imports " + path);
      }
    }
  }
  return leaks.sort();
}

test("shipped tool imports resolve inside the package without test helpers or node_modules", () => {
  expect(packageLeaks(realpathSync(join(import.meta.dir, "../../../..")))).toEqual([]);
});

test("a shipped helper cannot hide test dependencies in builtins or lazy imports", () => {
  const tree = createTree();
  try {
    tree.write("skills/entry.ts", '#!/usr/bin/env bun\nimport "./helper";');
    tree.write("skills/tests/driver.ts", "export const run = () => {};");
    tree.write("skills/tests/preload.ts", "export {};");
    tree.write("skills/helper.ts", `
      import "node:path";
      import type { Suite } from "./tests/types";
      export { test } from "bun:test";
      export const suite = require("node:test");
      export const load = () => import("./tests/" + "driver");
      export const preload = require.resolve("./tests/preload");
    `);
    expect(packageLeaks(realpathSync(tree.root))).toEqual([
      "skills/helper.ts imports ./tests/driver",
      "skills/helper.ts imports ./tests/preload",
      "skills/helper.ts imports bun:test",
      "skills/helper.ts imports node:test",
    ]);
  } finally { tree.cleanup(); }
});
