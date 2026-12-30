import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { doctorCommand } from "../commands/doctor";
import { notARepoRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

// The finished plan of the fictional catalog. Agent runs start from it, so it has to stay a valid plan.

const PLAN = join(import.meta.dir, "fixtures/public-catalog/spec");
const files = [...new Bun.Glob("**/*.md").scanSync({ cwd: PLAN })].sort();
let tree: Tree;
beforeEach(() => {
  tree = createTree();
  cpSync(PLAN, join(tree.root, "docs/specs/hours-in-bursts"), { recursive: true });
});
afterEach(() => tree.cleanup());

const checked = (paths: string[]) => doctorCommand(tree.root, ["hours-in-bursts", ...paths.flatMap(path => ["--file", path])], notARepoRunner);

test("a plan in files passes the check of all its files together", () => {
  expect(checked(files)).toStartWith(`doctor: clean (${files.length} files)`);
});

test("a comparison can be the last result, without a phase that builds on it", () => {
  tree.write("docs/specs/hours-in-bursts/progress.md", "- [ ] Phase 1 — Compare the readers → `phases/phase-1-compare-readers.md`\n");
  expect(checked(["CLAUDE.md", "progress.md", "phases/phase-1-compare-readers.md"])).toStartWith("doctor: clean (3 files)");
  expect(checked([])).toBe("doctor: clean (1 spec)");
});
