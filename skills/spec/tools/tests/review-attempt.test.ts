import { expect, test } from "bun:test";
import { reviewAttempt } from "../publish/review-attempt";
import { createTree } from "./tree";

test("a new turn or projected tip cannot buy another upload for the same findings", () => {
  const tree = createTree();
  try {
    const sha = "b".repeat(40);
    const original = { turn: "first", publishedAt: "a".repeat(40) };
    expect(reviewAttempt(tree.root, sha, original).absent()).toBeTrue();
    expect(reviewAttempt(tree.root, sha, original).begin()).toBeTrue();
    const restarted = reviewAttempt(tree.root, sha, original);
    expect(restarted.matches()).toBeTrue();
    expect(restarted.begin()).toBeFalse();
    for (const change of [{ turn: "later" }, { publishedAt: "c".repeat(40) }]) {
      const other = reviewAttempt(tree.root, sha, { ...original, ...change });
      expect(other.absent()).toBeFalse();
      expect(other.matches()).toBeFalse();
      expect(other.begin()).toBeFalse();
    }
    expect(restarted.matches()).toBeTrue();
  } finally { tree.cleanup(); }
});
