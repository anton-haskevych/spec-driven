import { expect, test } from "bun:test";
import { listCommand } from "../commands/list";
import { asyncStubRunner, stubRunner } from "./stub-runner";
import { createTree, joinedFiles, withSettings } from "./tree";

test("local table refuses frozen progress without fetching even with an origin", async () => {
  const tree = createTree();
  try {
    withSettings(tree);
    joinedFiles(tree, []);
    const runner = stubRunner([[["git", "remote", "get-url", "origin"], { stdout: "origin" }],
      [["git", "symbolic-ref"], { code: 1 }], [["git", "for-each-ref"], {}]]);
    const deps = { runner, asyncRunner: asyncStubRunner([]), env: {}, now: new Date(), claudeHome: tree.root };
    const result = await listCommand(tree.root, ["table", "--json", "--local"], deps);
    expect(runner.calls.filter(call => call.includes("fetch") || call.includes("ls-remote"))).toEqual([]);
    expect(JSON.parse(result)).toMatchObject({ error: expect.stringContaining("snapshot unavailable for alpha") });
    await listCommand(tree.root, ["table"], deps);
    expect(runner.calls.some(call => call.includes("fetch"))).toBeTrue();
  } finally { tree.cleanup(); }
});

test("bare local list with no cached default uses only checkout data", async () => {
  const tree = createTree();
  try {
    tree.spec("file-plan", {});
    const runner = stubRunner([]);
    const asyncRunner = asyncStubRunner([]);
    const text = await listCommand(tree.root, ["--local"], { runner, asyncRunner, env: {}, now: new Date(), claudeHome: tree.root });
    expect(runner.calls.every(([tool]) => tool === "git")).toBeTrue();
    expect(asyncRunner.calls).toBeEmpty();
    expect(text).toContain("file-plan");
    expect(text).toContain("cached origin/HEAD");
  } finally { tree.cleanup(); }
});
