import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { importScanner } from "./real-git/scan";
import { createTree } from "./tree";

function lint(files: Record<string, string>) {
  const tree = createTree();
  try {
    tree.write("bunfig.toml", readFileSync("bunfig.toml", "utf8"));
    for (const [name, source] of Object.entries(files)) tree.write("skills/spec/tools/" + name, source);
    const result = Bun.spawnSync([process.execPath, "lint", "--format=unix", "--quiet"], { cwd: tree.root });
    return { status: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
  } finally { tree.cleanup(); }
}

test("configured lint rejects an indirect cycle but permits an erased return edge", () => {
  const chain = { "a.ts": 'import { b } from "./b"; export type A = string; export const a = () => b();', "b.ts": 'import { c } from "./c"; export const b = () => c();' };
  const cycle = lint({ ...chain, "c.ts": 'import { a } from "./a"; export const c = () => a();' });
  expect(cycle.output).toContain("import/no-cycle");
  expect(cycle.status).toBe(1);
  const types = lint({ ...chain, "c.ts": 'import type { A } from "./a"; export const c = (): A => "ok";' });
  expect(types.status, types.output).toBe(0);
});

test("runtime traversal catches side-effect cycles even without named imports", () => {
  const tree = createTree();
  try {
    const a = tree.write("a.ts", 'import "./b";');
    tree.write("b.ts", 'import "./c";');
    tree.write("c.ts", 'import type { A } from "./a";');
    expect(importScanner(tree.root).reaches(a, [a])).toBeFalse();
    tree.write("c.ts", 'import "./a";');
    expect(importScanner(tree.root).reaches(a, [a])).toBeTrue();
  } finally { tree.cleanup(); }
});
