import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { laneTreeFacts } from "../trees/lane-facts";
import { strictRunner } from "./stub-runner";

const lane = { spec: "x", specBranch: "feat/x", laneOpen: false };
const tree = { branch: "feat/x-pr-b", head: "local" };
const target = "a".repeat(40);

test("only a published destination that covers the checkout and pushed lane permits cleanup", () => {
  for (const [reply, expected] of [[{}, true], [{ stdout: "extra commit" }, false], [{ code: 128 }, false]] as const) {
    const git = gitAt("/repo", strictRunner([
      [["git", "--no-replace-objects", "rev-list", "-1", "local", "refs/remotes/origin/feat/x-pr-b", "--not", target], reply],
    ]));
    expect(laneTreeFacts(git, tree, lane, target).published).toBe(expected);
  }
});

test("a copied PR number needs a verified merged head containing the local tip", () => {
  const merged = { spec: "x", laneOpen: false, mergedPr: 31 };
  const git = gitAt("/repo", strictRunner([
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", "local", target], {}],
  ]));
  expect(laneTreeFacts(git, tree, merged).published).toBeFalse();
  expect(laneTreeFacts(git, tree, merged, target).published).toBeTrue();
});
