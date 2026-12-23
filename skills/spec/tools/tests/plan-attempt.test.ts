import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { publicationAuthor } from "../runtime/codex/planning-publication-git";
import { sequencedRunner, stubRunner } from "./stub-runner";

test("all three file commits require the configured author and committer", () => {
  const actor = "Owner <owner@example.com>";
  const runner = stubRunner([
    [["git", "var"], { stdout: actor + " 123 +0000" }],
    [["git", "--no-replace-objects"], { stdout: [actor, actor].join("\0") }],
  ]);
  const head = "a".repeat(40), publish = "b".repeat(40);
  expect(publicationAuthor(gitAt("/repo", runner), head, publish)).toBe(actor);
  expect(runner.calls.slice(1).map(call => call.at(-2))).toEqual([head, publish, publish + "^2"]);
  const wrong = sequencedRunner([[["git"], [{ stdout: actor + " 123 +0000" }, { stdout: [actor, "Peer"].join("\0") }]]]);
  expect(publicationAuthor(gitAt("/repo", wrong), head, publish)).toBeUndefined();
});

