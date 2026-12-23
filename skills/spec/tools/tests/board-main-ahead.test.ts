import { describe, expect, test } from "bun:test";
import { buildBoard } from "../board/lanes";
import { MAIN_AHEAD_MINUTES, mainAhead, mainAheadRows } from "../board/main-ahead";
import { mainBehind } from "../board/main-behind";
import { renderBoard } from "../board/render";
import { gitAt, type Git } from "../core/git";
import type { RunResult } from "../core/run";
import { needRows, type NeedOwners } from "../page/needs";
import { boardInputs, NOW } from "./board-factories";
import { strictRunner } from "./stub-runner";

const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const ahead = (minutes: number) => ({ branch: "main", commits: 4, since: minutesAgo(minutes) });
const BASE = { branch: "main", sha: "abc123" };

function gitAnswering(stdout: string, code = 0): Git & { asked: string[][] } {
  const asked: string[][] = [];
  const run = (args: readonly string[]): RunResult => {
    asked.push([...args]);
    return { code, stdout, stderr: code === 0 ? "" : "fatal: bad revision" };
  };
  return {
    asked,
    run,
    out: (args) => {
      const result = run(args);
      return result.code === 0 ? { ok: true, value: result.stdout.trim() } : { ok: false, reason: result.stderr };
    },
  };
}

describe("mainAhead", () => {
  test("counts the local default branch's commits past origin's tip, oldest commit's date as since", () => {
    const git = gitAnswering("2026-10-01T19:00:00Z\n2026-10-01T18:00:00Z\n");
    expect(mainAhead(git, BASE)).toEqual({ branch: "main", commits: 2, since: "2026-10-01T18:00:00Z" });
    expect(git.asked).toEqual([["log", "--format=%cI", "abc123..refs/heads/main"], ["merge-base", "--is-ancestor", "abc123", "refs/heads/main"]]);
  });

  test("origin moved and changed the same lines: a conflict, which a push can't clear", () => {
    const runner = strictRunner([
      [["git", "log", "--format=%cI", "abc123..refs/heads/main"], { stdout: "2026-10-01T18:00:00Z\n" }],
      [["git", "merge-base", "--is-ancestor", "abc123", "refs/heads/main"], { code: 1 }],
      [["git", "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "abc123", "refs/heads/main"], { code: 1, stdout: "t\0docs/specs/a/design.md\0\0" }],
    ]);
    expect(mainAhead(gitAt("/repo", runner), BASE)).toEqual({ branch: "main", commits: 1, since: "2026-10-01T18:00:00Z", conflict: true });
  });

  test("nothing ahead, or no local default branch, is no value", () => {
    expect(mainAhead(gitAnswering(""), BASE)).toBeUndefined();
    expect(mainAhead(gitAnswering("", 128), BASE)).toBeUndefined();
  });
});

describe("mainAheadRows", () => {
  test("is a row once the oldest unpublished commit is past the grace", () => {
    expect(mainAheadRows(boardInputs([], { mainAhead: ahead(MAIN_AHEAD_MINUTES + 1) }), NOW)).toEqual([{ kind: "main-ahead", ...ahead(MAIN_AHEAD_MINUTES + 1) }]);
  });

  test("a commit a session is about to publish, or none at all, is not", () => {
    expect(mainAheadRows(boardInputs([], { mainAhead: ahead(5) }), NOW)).toEqual([]);
    expect(mainAheadRows(boardInputs([]), NOW)).toEqual([]);
  });
});

test("the board puts it first under needs you, in words", () => {
  const board = buildBoard(boardInputs([], { mainAhead: ahead(180) }), NOW);
  expect(board.lanes.needsYou[0]).toMatchObject({ kind: "main-ahead", commits: 4 });
  expect(renderBoard(board)).toContain("main has 4 commits not on origin");
  expect(renderBoard(board)).toContain("since 3h ago → push them: spec.ts push, in the main checkout");
  const conflicted = buildBoard(boardInputs([], { mainAhead: { ...ahead(180), conflict: true } }), NOW);
  expect(renderBoard(conflicted)).toContain("→ origin changed the same lines: spec.ts resolve-docs, in the main checkout");
});

test("a main folder that an edit keeps behind says so, until the edit or the folder's commit is another", () => {
  const edited = (head: string, status: string) => mainBehind(gitAnswering(status), { judged: "old new", inTheWay: { kind: "edits", paths: ["docs/a.md"] }, behind: 4 },
    [{ path: "/repo", head, branch: "main", detached: false, locked: false, prunable: false, isMain: true }], "main");
  const held = edited("old", " M docs/a.md\0");
  expect(renderBoard(buildBoard(boardInputs([], { mainBehind: held }), NOW))).toContain("Main is 4 commits behind. Your edit in docs/a.md is in the way. It was left alone.");
  expect(edited("old", "")).toBeUndefined();
  expect(edited("moved", " M docs/a.md\0")).toBeUndefined();
});

test("the page ranks it above questions and PRs, as everyone's row", () => {
  const owners: NeedOwners = { specOwner: () => undefined, cardAssignee: () => undefined, cardAsking: () => undefined, now: NOW };
  const lanes = { needsYou: [{ kind: "merge" as const, spec: "a", pr: 7 }, { kind: "main-ahead" as const, ...ahead(180) }] };
  const needs = needRows({ lanes: { ...buildBoard(boardInputs([]), NOW).lanes, ...lanes }, me: "anton" }, [], owners);
  expect(needs.rows.map((row) => row.kind)).toEqual(["main-ahead", "merge"]);
  expect(needs.rows[0]).toMatchObject({ mark: "M", late: true });
  expect(needs.mine).toBe(2);
});
