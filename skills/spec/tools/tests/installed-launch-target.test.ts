import { expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { createTree } from "./tree";
import { launchFixtureTarget } from "./installed-file-proof-catalogs";

test("a marked launch uses exactly one physical assigned tree, including managed Darwin allocations", () => {
  const tree = createTree();
  try {
    const root = realpathSync(tree.root);
    const trees = join(root, "trees");
    const target = join(trees, "alpha-fresh-" + "a".repeat(64));
    mkdirSync(target, { recursive: true });
    expect(launchFixtureTarget(root)).toBe(target);
    mkdirSync(join(trees, "alpha"));
    expect(() => launchFixtureTarget(root)).toThrow();
  } finally { tree.cleanup(); }
});

test.each(["other", "alpha-fresh-123", "alpha", "alpha-fresh-" + "0".repeat(64)])(
  "refuses a different or linked test target %s", name => {
    const tree = createTree();
    try {
      const root = realpathSync(tree.root);
      const trees = join(root, "trees");
      mkdirSync(trees);
      const path = join(trees, name);
      if (name === "other" || name.endsWith("123")) mkdirSync(path);
      else symlinkSync(root, path);
      expect(() => launchFixtureTarget(root)).toThrow();
    } finally { tree.cleanup(); }
  },
);
