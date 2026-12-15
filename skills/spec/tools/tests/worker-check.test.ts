import { linkSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { exerciseSources, workerCommit } from "./support/commands/worker-check";
import { createTree } from "./tree";

test("the bounded test gate rejects unsupported project inputs", () => {
  for (const [path, text] of [
    ["EXTRA.md", "# Unexpected"], ["AGENTS.md", "x".repeat(65537)], ["AGENTS.md.ts", ""],
    ["example.ts", String.raw`const \u0061 = 0`],
    ["package.json", "{}"], ["docs/extra.test.ts", ""], ["bunfig.toml", ""], ["unrelated.js", ""],
    ["example.ts", 'import { spawn } from "node:child_process"'], ["example.ts", "Bun.spawn([])"],
    ["example.ts", 'import("../other.ts")'], ["example.ts", 'import "./elsewhere/test"'],
  ] as const) {
    const tree = createTree("worker-check-");
    try {
      tree.write("docs/notes.md", "# Example");
      tree.write("example.test.ts", 'import { test } from "bun:test"; test("passes", () => {});');
      expect(exerciseSources(tree.root)).toBeTruthy();
      tree.write(path, text);
      expect(exerciseSources(tree.root), path).toBeUndefined();
    } finally { tree.cleanup(); }
  }
});

test("the handoff commit takes a matching file pair and preserves the worker's decisions", () => {
  const args = ["worker", "commit", "alpha", "1", "words.ts", "words.test.ts"];
  expect(workerCommit([...args, "1", "2"])?.footer).toContain("say if wrong 1 · PR group ready no · next phase 2");
  for (const values of [[], ["1"], ["-1", "2"], ["0", "../bad"], ["0", "nothing", "extra"]])
    expect(workerCommit([...args, ...values])).toBeUndefined();
  expect(workerCommit([...args.slice(0, 5), "other.test.ts", "0", "nothing"])).toBeUndefined();
});

test("bounded test admission accepts root guidance alongside ordinary text fixtures", () => {
  const tree = createTree("worker-guidance-");
  try {
    tree.write("docs/notes.md", "# Example");
    tree.write("words.ts", "export function words(text: string) { return 0; }");
    tree.write("words.test.ts", String.raw`import { expect, test } from "bun:test"; import { words } from "./words";
      test("spaces", () => expect(words(" a\t b\r\n${String.fromCharCode(160)}c")).toBe(3));`);
    const before = exerciseSources(tree.root);
    expect(before).toBeTruthy();
    for (const file of ["AGENTS.md", "CLAUDE.md", "README.md", ".gitattributes"]) {
      tree.write(file, "Local guidance");
      expect(exerciseSources(tree.root)).toBe(before);
    }
  } finally { tree.cleanup(); }
});

test.each(["hard", "symbolic"])("bounded test admission holds %s linked instructions", mode => {
  const tree = createTree("worker-links-");
  try {
    const original = tree.write("docs/notes.md", "# Example");
    tree.write("words.test.ts", "export {}");
    expect(exerciseSources(tree.root)).toBeTruthy();
    const file = join(tree.root, "AGENTS.md");
    if (mode === "hard") linkSync(original, file);
    else symlinkSync(original, file);
    expect(exerciseSources(tree.root)).toBeUndefined();
  } finally { tree.cleanup(); }
});
