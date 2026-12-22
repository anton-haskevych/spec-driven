import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, renameSync } from "node:fs";
import { gitAt } from "../core/git";
import { reachedOn } from "../crew/read-landed-work";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";

const SHARED = "feat/alpha";
let repo: TestRepo, lane: WorkingCopy;
const heads: Record<"ticked" | "merged" | "snapshot" | "fix", string> = { ticked: "", merged: "", snapshot: "", fix: "" };
const reached = (branch = SHARED) => reachedOn(gitAt(repo.dir, isolatedRunner), branch);
const commitOn = (copy: WorkingCopy, message: string) => {
  copy.write(message + ".txt", message);
  copy.commitAll(message);
  return copy.git("rev-parse", "HEAD");
};

// One lane: a merged-back tick, a local docs snapshot merge on top of it, then a fix nobody merged back.
beforeAll(() => {
  repo = repoWithOrigin("landed-work-");
  repo.git("push", "-q", "origin", "HEAD:refs/heads/" + SHARED);
  lane = repo.addWorktree("lane", "feat/alpha-pr-a");
  heads.ticked = commitOn(lane, "task");
  heads.merged = commitOn(lane, "handoff");
  lane.git("push", "-q", "origin", "HEAD:refs/heads/" + SHARED);
  const main = repo.clone("elsewhere");
  commitOn(main, "docs");
  main.git("push", "-q", "origin", "HEAD:main");
  lane.git("fetch", "-q", "origin");
  lane.git("merge", "-q", "--no-ff", "--no-edit", "origin/main");
  heads.snapshot = lane.git("rev-parse", "HEAD");
  heads.fix = commitOn(lane, "late fix");
});
afterAll(() => { repo.cleanup(); });

test("a tick counts by its full or short commit, and a commit this clone lacks is unread, not missing", () => {
  const { commit } = reached();
  expect(commit(heads.ticked)).toBeTrue();
  expect(commit(heads.ticked.slice(0, 8))).toBeTrue();
  expect(commit(heads.fix)).toBeFalse();
  expect(commit("d".repeat(40))).toEqual({ unread: expect.stringContaining("not in this clone") });
});

test("a launch is judged by the lane's own commits, so a local snapshot merge is fine and a late fix is not", () => {
  const { launch } = reached();
  expect(launch(heads.merged)).toBeTrue();
  expect(launch(heads.snapshot)).toBeTrue();
  // Also the end of a second worker that started on the fix and made nothing itself.
  expect(launch(heads.fix)).toBeFalse();
});

test("without origin what the last copy holds still counts, and the rest is unread", () => {
  expect(reached("feat/gone").commit(heads.ticked)).toEqual({ unread: expect.stringContaining("feat/gone") });
  expect(existsSync(repo.origin)).toBeTrue();
  renameSync(repo.origin, repo.origin + ".away");
  try {
    const { commit, launch } = reached();
    expect(commit(heads.ticked)).toBeTrue();
    expect(commit(heads.fix)).toEqual({ unread: expect.stringContaining("cannot read " + SHARED) });
    expect(launch(heads.fix)).toEqual({ unread: expect.stringContaining("cannot read " + SHARED) });
  } finally { renameSync(repo.origin + ".away", repo.origin); }
});
