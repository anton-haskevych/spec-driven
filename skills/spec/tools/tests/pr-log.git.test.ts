import { afterEach, describe, expect, test } from "bun:test";
import { prCommand } from "../commands/pr";
import { prLog } from "../commands/pr/log";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

const ZONE = "America/Los_Angeles";

describe("pr log", () => {
  let repo: TestRepo;
  afterEach(() => repo?.cleanup());
  const at = new Date("2026-10-11T04:18:00Z");

  test("--add writes a note that every worktree's pr log reads", () => {
    repo = repoWithOrigin("spec-pr-log-");
    const tree = repo.addWorktree("tree", "feat/tree");
    expect(prCommand(repo.dir, ["log", "921"])).toBe("PR #921: no babysit log on this machine");
    expect(prLog(tree.dir, ["#921", "--add", "test failure · ours"], isolatedRunner, at)).toBe("PR #921: note added");
    expect(prLog(repo.dir, ["921"], isolatedRunner, at, ZONE)).toBe("PR #921 babysit log · no babysit started\n21:18 note · test failure · ours");
  });

  test("--start, --pushed and --stopped write the events the babysit limits count from", () => {
    repo = repoWithOrigin("spec-pr-log-events-");
    repo.write("a.txt", "a");
    repo.commitAll("fix: reset the simulated reader");
    const head = repo.git("rev-parse", "--short=7", "HEAD").trim();
    expect(prLog(repo.dir, ["921", "--start", "fast-parallel-backend-tests", "--group", "B"], isolatedRunner, at)).toBe("PR #921: babysit started");
    expect(prLog(repo.dir, ["921", "--pushed"], isolatedRunner, at)).toBe(`PR #921: push logged · ${head}`);
    expect(prLog(repo.dir, ["921", "--stopped", "fails on main too"], isolatedRunner, at)).toBe("PR #921: stop logged");
    expect(prLog(repo.dir, ["921"], isolatedRunner, at, ZONE).split("\n")).toEqual([
      "PR #921 babysit · B · fast-parallel-backend-tests · started 21:18 · 0 reruns · 1 fix push",
      "21:18 babysit-start",
      `21:18 pushed · ${head} · fix: reset the simulated reader`,
      "21:18 stopped · fails on main too",
    ]);
  });
});
