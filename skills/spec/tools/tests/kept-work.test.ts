import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { keptWorkLines, readKeptWork } from "../crew/kept-work";
import type { OriginTips } from "../crew/origin-branches";
import { stubRunner } from "./stub-runner";

const NEXT = "a".repeat(40), HERE = "b".repeat(40), AWAY = "c".repeat(40);

const runner = stubRunner([
  [["git", "--no-optional-locks", "worktree", "list"], { stdout: `worktree /main\nHEAD ${NEXT}\nbranch refs/heads/main\n` }],
  [["git", "cat-file", "-e", AWAY + "^{commit}"], { code: 1 }],
  [["git", "cat-file"], {}],
  [["git", "--no-replace-objects", "rev-list", "--count", HERE], { stdout: "2\n" }],
]);
const lines = (tips: ReturnType<OriginTips["tips"]>) =>
  keptWorkLines({ lanes: readKeptWork(gitAt("/main", runner), runner, ["lane-a", "lane-b"], NEXT, { tips: () => tips }) });

test("a lane that origin was listed without has nothing to tell, and one that is not here yet says so", () => {
  expect(lines({ ok: true, value: new Map([["refs/heads/lane-a", HERE]]) }).join()).toContain("lane-a (2 commits).");
  expect(lines({ ok: true, value: new Map() })).toEqual([]);
  expect(lines({ ok: true, value: new Map([["refs/heads/lane-b", AWAY]]) }).join()).toContain("lane-b (not fully read: its newest commit is not on this computer yet)");
});

test("branches that were never listed are not called empty", () => {
  expect(lines({ ok: false, reason: "not listed yet" }).join()).toContain("lane-a (not fully read: not listed yet), lane-b (not fully read: not listed yet)");
});
