import type { RunOptions, RunResult } from "../core/run";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { gitAt } from "../core/git";
import { commitsNowhereElse } from "../workspaces/changes";
import { editedFiles } from "../workspaces/folders";
import { scanWorkspaces, type WorkspaceScanResult } from "../workspaces/scan";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { asyncStubRunner, stubRunner } from "./stub-runner";

describe("scanWorkspaces (real git)", () => {
  let repo: TestRepo;
  let scan: WorkspaceScanResult;
  let merged: string;
  let editing: string;
  let work: WorkingCopy;

  beforeAll(async () => {
    repo = repoWithOrigin("spec-scan-");
    repo.write("docs/specs/alpha/CLAUDE.md", "# Alpha\n");
    repo.write("docs/specs/beta/CLAUDE.md", "# Beta\n");
    repo.commitAll("specs");
    repo.git("push", "-q", "origin", "main");
    const baseSha = repo.git("rev-parse", "origin/main");

    merged = realpathSync(repo.addWorktree("merged", "merged-branch").dir);
    const worktree = work = repo.addWorktree("editing", "edit-branch");
    worktree.write("docs/specs/beta/progress.md", "- [x] Phase 1\n");
    worktree.commitAll("beta progress");
    worktree.write("docs/specs/alpha/design.md", "draft\n");
    editing = realpathSync(worktree.dir);

    const result = await scanWorkspaces(gitAt(repo.dir, isolatedRunner), isolatedAsyncRunner, baseSha, new Set());
    if (!result.ok) throw new Error(result.reason);
    scan = result.value;
  });

  afterAll(() => repo.cleanup());

  test("scans the main checkout and the worktree with work, and counts the merged one", () => {
    expect(scan.scans.map((entry) => [entry.workspace.path, entry.specs])).toEqual([
      [realpathSync(repo.dir), []],
      [editing, ["alpha", "beta"]],
    ]);
    expect(scan.counts).toEqual({ merged: 1, unknownBase: 0, unreadable: 0 });
    expect(scan.scans.some((entry) => entry.workspace.path === merged)).toBe(false);
  });

  // One status answers for spec documents and for everything else.
  test("reads new folders above and below a spec root, and both ends of a move", async () => {
    const read = async () => {
      const files = await editedFiles(isolatedAsyncRunner, { path: editing, head: "", detached: false, locked: false, prunable: false, isMain: false });
      return files.ok ? files.value : files;
    };
    work.write("web/docs/specs/gamma/CLAUDE.md", "# Gamma\n");
    work.write("docs/specs/delta/CLAUDE.md", "# Delta\n");
    work.git("mv", "docs/specs/beta/CLAUDE.md", "docs/specs/alpha/moved.md");
    expect(await read()).toEqual({
      edited: ["docs/specs/alpha/moved.md", "docs/specs/beta/CLAUDE.md", "docs/specs/alpha/design.md", "docs/specs/delta/", "web/"],
      specs: ["alpha", "beta", "delta", "gamma"],
    });
  });

  test("counts commits only this computer has, whatever a round knew of the rest", async () => {
    const head = work.git("rev-parse", "HEAD");
    expect(await commitsNowhereElse(isolatedAsyncRunner, editing, [])).toBe(1);
    expect(await commitsNowhereElse(isolatedAsyncRunner, editing, ["c".repeat(40)])).toBe(1);
    expect(await commitsNowhereElse(isolatedAsyncRunner, editing, [head])).toBe(0);
  });

  test("workspace reads have an output deadline and an expired status cannot hide edits", async () => {
    const reads: (RunOptions | undefined)[] = [];
    const result = await scanWorkspaces(gitAt(repo.dir, isolatedRunner), { async run(argv, options) {
      if (!argv.includes("status")) return isolatedAsyncRunner.run(argv, options);
      reads.push(options);
      return { code: 124, timeoutStage: "output drain", stdout: "", stderr: "timed out after 1 ms" };
    } }, repo.git("rev-parse", "origin/main"), new Set());
    expect(reads.length).toBeGreaterThan(0);
    for (const options of reads) {
      expect(options?.timeoutMs).toBeGreaterThan(0);
      expect(options?.boundOutput).toBeTrue();
    }
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("timed out") });
  });
});

describe("scanWorkspaces (stubbed git)", () => {
  const BASE = "b".repeat(40);
  const OLD = "o".repeat(40);
  const worktrees = "worktree /repo\nHEAD " + BASE + "\nbranch refs/heads/main\n\nworktree /w/old\nHEAD " + OLD + "\nbranch refs/heads/old\n\n";
  const git = gitAt("/repo", stubRunner([
    [["git", "--no-optional-locks", "worktree"], { stdout: worktrees }],
  ]));

  async function counts(mergeBase: Partial<RunResult>) {
    const runner = asyncStubRunner([
      [["git", "--no-optional-locks", "diff"], { code: 128, stderr: "fatal: bad object" }],
      [["git", "--no-optional-locks", "status"], {}],
      [["git", "merge-base", BASE, BASE], { stdout: BASE }],
      [["git", "merge-base", BASE, OLD], mergeBase],
    ]);
    const result = await scanWorkspaces(git, runner, BASE, new Set());
    if (!result.ok) throw new Error(result.reason);
    return { counts: result.value.counts, scanned: result.value.scans.map((scan) => scan.workspace.path) };
  }

  test("a worktree that shares no history with base is unknown-base", async () => {
    expect(await counts({ code: 1 })).toEqual({ counts: { merged: 0, unknownBase: 1, unreadable: 0 }, scanned: ["/repo"] });
  });

  test("a worktree whose diff fails is unreadable, and hides no other", async () => {
    expect(await counts({ stdout: "older" })).toEqual({ counts: { merged: 0, unknownBase: 0, unreadable: 1 }, scanned: ["/repo"] });
  });

  test("fails as a whole only when the worktree list itself can't be read", async () => {
    const result = await scanWorkspaces(gitAt("/repo", stubRunner([])), asyncStubRunner([]), BASE, new Set());
    expect(result.ok).toBe(false);
  });
});
