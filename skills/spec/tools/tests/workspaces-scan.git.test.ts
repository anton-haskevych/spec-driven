import type { RunOptions, RunResult } from "../core/run";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { commitsNowhereElse } from "../workspaces/history";
import { basesThatHold, editedFiles } from "../workspaces/folders";
import { loadWorkspaces } from "../workspaces/list";
import { valueOf } from "./hub-fixture";
import { scanListedWorkspaces, scanWorkspaces, type WorkspaceScanResult } from "../workspaces/scan";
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
      const files = await editedFiles(isolatedAsyncRunner, { path: editing });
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
    const head = work.git("rev-parse", "HEAD"), before = work.git("rev-parse", "HEAD~1");
    // One branch on top of the other has the commits of both.
    const next = work.git("commit-tree", "-p", head, "-m", "next", "HEAD^{tree}");
    const counts = async (...known: string[]) => Object.fromEntries(await commitsNowhereElse(isolatedAsyncRunner, editing, [head, before, next], known) ?? []);
    expect(await counts()).toEqual({ [head]: 1, [before]: 0, [next]: 2 });
    expect(await counts("c".repeat(40))).toEqual({ [head]: 1, [before]: 0, [next]: 2 });
    expect(await counts(head)).toEqual({ [head]: 0, [before]: 0, [next]: 1 });
    expect(await commitsNowhereElse(isolatedAsyncRunner, editing, ["no-such-branch"], [])).toBeUndefined();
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

describe("what is remembered of history and the check before a start (real git)", () => {
  let repo: TestRepo, apart: WorkingCopy, taken: WorkingCopy, deleting: WorkingCopy;
  beforeAll(() => {
    repo = repoWithOrigin("spec-history-");
    repo.write("web/docs/specs/nested/CLAUDE.md", "# Nested\n");
    repo.write("docs/specs/alpha/CLAUDE.md", "# Alpha\n");
    repo.commitAll("specs");
    apart = repo.addWorktree("apart", "apart");
    taken = repo.addWorktree("taken", "taken");
    deleting = repo.addWorktree("deleting", "deleting");
  });
  afterAll(() => repo.cleanup());

  test("main goes forward, takes in part of a branch, and goes back: only a branch with another merge base is asked again", async () => {
    const start = repo.git("rev-parse", "HEAD");
    for (const [name, tree] of [["apart", apart], ["taken", taken]] as const) {
      for (const n of [1, 2]) { tree.write(`${name}.md`, `${n}`); tree.commitAll(`${name} ${n}`); }
    }
    repo.write("other.md", "x");
    repo.commitAll("main alone");
    const alone = repo.git("rev-parse", "HEAD");
    repo.git("merge", "-q", "--no-ff", "-m", "half of taken", "taken~1");
    const half = repo.git("rev-parse", "HEAD");
    const trees = [apart, taken].map(({ dir, git }) => ({ path: realpathSync(dir), head: git("rev-parse", "HEAD"), detached: false, locked: false, prunable: false, isMain: false }));
    const base = (head: string, main: string) => repo.git("merge-base", main, head);
    for (const [was, now, expected] of [[start, alone, 2], [alone, half, 1], [start, half, 1], [half, alone, 1], [half, start, 1], [alone, start, 2]] as const) {
      const known = new Map(trees.map(({ path, head }) => [path, { head, main: was, mergeBase: base(head, was), committed: [] }]));
      const holding = await basesThatHold(isolatedAsyncRunner, trees, now, known);
      expect(holding.size).toBe(expected);
      for (const { path, head } of trees) if (holding.has(path)) expect(base(head, now)).toBe(base(head, was));
    }
  });

  test("a start sees a nested spec whose whole folder was deleted, and one in a new folder", async () => {
    const path = realpathSync(deleting.dir);
    rmSync(join(path, "web"), { recursive: true });
    deleting.write("docs/specs/alpha/new/note.md", "x");
    const [listed] = valueOf(loadWorkspaces(gitAt(repo.dir, isolatedRunner))).filter((each) => each.path === path);
    const scan = async (names: string[], roots: string[]) => valueOf(await scanListedWorkspaces(isolatedAsyncRunner, repo.git("rev-parse", "HEAD"), new Set(), [listed!], { names, known: new Map(), roots })).scans.map(({ specs }) => specs);
    expect(await scan(["alpha", "nested"], ["web/docs/specs"])).toEqual([["alpha", "nested"]]);
    expect(await scan(["alpha"], [])).toEqual([["alpha"]]);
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
