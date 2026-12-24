import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { RunResult } from "../core/run";
import { onlyCopiesIn } from "../workspaces/only-copies";
import { emptyFolder, strictRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree, folder: string, main: string;
beforeEach(() => {
  tree = createTree("only-copies-");
  const root = realpathSync(tree.root);
  [folder, main] = [join(root, "folder"), join(root, "main")];
  tree.write("folder/tracked", ""); tree.write("main/tracked", "");
});
afterEach(() => tree.cleanup());

const look = (ignored: Partial<RunResult>, now?: () => number, committed: string[] = []) => onlyCopiesIn(gitAt(main, strictRunner(emptyFolder(folder, main, ignored, committed))), folder, main, now);
const found = (...entries: string[]) => look({ stdout: entries.map((entry) => `!! ${entry}\0`).join("") });

test("only the same file at the same place in the main folder excuses one", () => {
  for (const [path, text] of Object.entries({ ".env": "A=1", "a/.env": "A=1", "out/run.json": "{}", "out/old.json": "{}" })) tree.write("folder/" + path, text);
  for (const [path, text] of Object.entries({ ".env": "A=1", "a/.env": "A=2", "out/old.json": "{}" })) tree.write("main/" + path, text);
  expect(found(".env", "a/.env", "out/")).toEqual({ ok: true, value: ["a/.env", "out/"] });
});

test("a link in the main folder that leads here is no copy, and a link here holds nothing", () => {
  tree.write("folder/.env", "A=1");
  symlinkSync(join(folder, ".env"), join(main, ".env"));
  symlinkSync(join(main, "tracked"), join(folder, "link"));
  expect(found(".env", "link")).toEqual({ ok: true, value: [".env"] });
});

test("a repository counts although the main folder has the same files, also as an installed package, and one that is only linked here doesn't", () => {
  for (const at of ["folder", "main"]) for (const path of ["own/.git/HEAD", "node_modules/lib/.git/HEAD", "web/node_modules/@crm/lib/.git/HEAD"]) tree.write(`${at}/${path}`, "ref");
  tree.write("folder/app/node_modules/a/index.js", "installed"); tree.write("elsewhere/.git/HEAD", "ref");
  symlinkSync(join(folder, "..", "elsewhere"), join(folder, "app/node_modules/linked"));
  expect(found("own/", "node_modules/", "web/node_modules/", "app/node_modules/")).toEqual({ ok: true, value: ["own/", "node_modules/", "web/node_modules/"] });
});

test("a file of a person's in the output of a build counts, unless the build copied it from a commit", () => {
  const files = { "package.json": "{}", "dist/app.js": "built", "dist/sub/export.csv": "orders", "build/V1__tables.sql": "create table", "logs/run.json": "{}", "node_modules/notes.md": "mine", "node_modules/a/README.md": "a package's own", "web/node_modules/a/README.md": "a package's own" };
  for (const [path, text] of Object.entries(files)) tree.write("folder/" + path, text);
  const entries = ["dist/", "build/", "logs/", "node_modules/", "web/node_modules/"].map((entry) => `!! ${entry}\0`).join("");
  expect(look({ stdout: entries }, undefined, ["create table"])).toEqual({ ok: true, value: ["dist/", "node_modules/"] });
  expect(look({ stdout: entries })).toMatchObject({ value: ["dist/", "build/", "node_modules/"] });
});

test("a cache that ignores its own content is still one when Git names what is in it", () => {
  tree.write("folder/.pytest_cache/README.md", "made");
  tree.write("folder/dist/a/app.js", "built"); tree.write("folder/dist/a/b.db", "rows"); tree.write("folder/package.json", "{}");
  expect(found(".pytest_cache/README.md", "dist/a/app.js", "dist/a/b.db")).toEqual({ ok: true, value: ["dist/a/b.db"] });
});

test("what can't be read or takes too long is never nothing, and what was found by then counts", () => {
  expect(look({ stderr: "warning: could not open directory 'private/': Permission denied" })).toEqual({ ok: false, reason: expect.stringContaining("Permission denied") });
  expect(look({ code: 124, stderr: "timed out after 60000 ms" })).toMatchObject({ ok: false });
  tree.write("folder/a/1", ""); tree.write("folder/b/1", "");
  const entries = { stdout: "!! a/\0!! b/\0" };
  let asked = 0;
  const lateAfter = (looks: number) => { asked = 0; return () => asked++ > looks ? 120_000 : 0; };
  expect(look(entries, lateAfter(0))).toMatchObject({ ok: false, reason: expect.stringContaining("too much") });
  expect(look(entries, lateAfter(2))).toEqual({ ok: true, value: ["a/"] });
});
