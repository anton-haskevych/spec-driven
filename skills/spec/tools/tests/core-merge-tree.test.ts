import { describe, expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { mergeTree, mergeTreeOutcome } from "../core/merge-tree";
import { strictRunner } from "./stub-runner";

describe("mergeTreeOutcome", () => {
  test("exit 0 is the merged tree", () => {
    expect(mergeTreeOutcome({ code: 0, stdout: "abc\0", stderr: "" })).toEqual({ kind: "clean", tree: "abc" });
  });

  test("exit 1 lists the conflicted files, unquoted", () => {
    const outcome = mergeTreeOutcome({ code: 1, stdout: "abc\0docs/specs/a/design.md\0docs/specs/café/b.md\0\0", stderr: "" });
    expect(outcome).toEqual({ kind: "conflict", tree: "abc", paths: ["docs/specs/a/design.md", "docs/specs/café/b.md"] });
  });

  test("any other exit is a failure, not a conflict", () => {
    const outcome = mergeTreeOutcome({ code: 129, stdout: "", stderr: "error: unknown option `write-tree'\n" });
    expect(outcome).toEqual({ kind: "failed", reason: "git merge-tree failed (needs git ≥ 2.38): error: unknown option `write-tree'" });
  });
});

test("mergeTree asks git for NUL-separated names, no messages", () => {
  const runner = strictRunner([[["git", "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "a", "b"], { stdout: "t\0" }]]);
  expect(mergeTree(gitAt("/repo", runner), "a", "b")).toEqual({ kind: "clean", tree: "t" });
});
