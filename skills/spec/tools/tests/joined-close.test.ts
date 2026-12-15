import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { priorDispatchesClosed } from "./support/runtime/codex/joined-close";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("joined-close-"); });
afterEach(() => tree.cleanup());

test("missing reservations do not clear an unmatched dispatch or damaged archive proof", () => {
  const dir = join(tree.root, "spec-board");
  mkdirSync(dir);
  const file = join(dir, "crew-confirm-" + "a".repeat(64) + ".json");
  expect(priorDispatchesClosed(tree.root)).toBeTrue();
  writeFileSync(file + ".sent", "{}");
  expect(priorDispatchesClosed(tree.root)).toBeFalse();
  writeFileSync(file + ".closed", "{}");
  expect(priorDispatchesClosed(tree.root)).toBeFalse();
  unlinkSync(file + ".sent");
  expect(priorDispatchesClosed(tree.root)).toBeFalse();
});
