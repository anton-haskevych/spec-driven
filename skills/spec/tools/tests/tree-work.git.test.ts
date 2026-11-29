import { afterEach, describe, expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { commitsNotOn, commitsOnNoRemote, ownCommitPaths, treeWork, uncommittedPaths } from "../workspaces/changes";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

let repo: TestRepo | undefined;
afterEach(() => repo?.cleanup());

function fresh(): TestRepo {
  repo = repoWithOrigin("tree-work-");
  return repo;
}

const workOf = (dir: string) => treeWork(gitAt(dir, isolatedRunner));

describe("treeWork", () => {
  test("a clean tree that matches the remote holds nothing", () => {
    expect(workOf(fresh().dir)).toEqual({ ok: true, value: { ahead: 0, edited: 0 } });
  });

  test("counts commits that are on no remote, and stops counting once they are pushed", () => {
    const work = fresh();
    work.write("a.txt", "a");
    work.commitAll("one");
    work.write("b.txt", "b");
    work.commitAll("two");
    expect(workOf(work.dir)).toEqual({ ok: true, value: { ahead: 2, edited: 0 } });
    work.git("push", "-q", "origin", "main");
    expect(workOf(work.dir)).toEqual({ ok: true, value: { ahead: 0, edited: 0 } });
  });

  test("a branch never pushed counts only its own commits, not the history it shares with the remote", () => {
    const work = fresh();
    work.git("checkout", "-q", "-b", "feat/x");
    work.write("a.txt", "a");
    work.commitAll("on the branch");
    expect(workOf(work.dir)).toEqual({ ok: true, value: { ahead: 1, edited: 0 } });
  });

  test("counts uncommitted paths: changed, new, renamed, and names git would quote", () => {
    const work = fresh();
    work.write("kept.txt", "1");
    work.write("old.txt", "1");
    work.commitAll("files");
    work.git("push", "-q", "origin", "main");
    work.write("kept.txt", "2");
    work.write("новий.txt", "x");
    work.git("mv", "old.txt", "new.txt");
    expect(workOf(work.dir)).toEqual({ ok: true, value: { ahead: 0, edited: 3 } });
  });

  test("a repo with no remote has no ahead to report", () => {
    const work = fresh();
    work.git("remote", "remove", "origin");
    work.write("a.txt", "a");
    expect(workOf(work.dir)).toEqual({ ok: true, value: { edited: 1 } });
  });

  test("outside a repository is a failure, not a count", () => {
    const result = workOf("/");
    expect(result.ok).toBe(false);
  });
});

describe("uncommittedPaths", () => {
  test("lists code and spec docs alike, and a new folder as one entry", () => {
    const work = fresh();
    work.write("src/x.ts", "1");
    work.commitAll("code");
    work.write("src/x.ts", "2");
    work.write("docs/specs/a/research/phase-2/note.md", "n");
    expect(uncommittedPaths(gitAt(work.dir, isolatedRunner))).toEqual({ ok: true, value: ["src/x.ts", "docs/"] });
  });

  test("outside a repository is a failure, not an empty list", () => {
    expect(uncommittedPaths(gitAt("/", isolatedRunner)).ok).toBe(false);
  });
});

describe("commitsOnNoRemote", () => {
  test("a repo with no remote says so instead of counting", () => {
    const work = fresh();
    work.git("remote", "remove", "origin");
    expect(commitsOnNoRemote(gitAt(work.dir, isolatedRunner))).toEqual({ ok: true, value: { kind: "no-remote" } });
  });

  test("counts commits on no remote ref", () => {
    const work = fresh();
    work.write("a.txt", "a");
    work.commitAll("one");
    expect(commitsOnNoRemote(gitAt(work.dir, isolatedRunner))).toEqual({ ok: true, value: { kind: "count", commits: 1 } });
  });
});

describe("commitsNotOn and ownCommitPaths", () => {
  test("a branch whose remote copy was deleted counts again once that ref is left out", () => {
    const work = fresh();
    work.git("checkout", "-q", "-b", "feat/x");
    work.write("src/x.ts", "x");
    work.commitAll("on the branch");
    work.git("push", "-q", "origin", "feat/x");
    const git = gitAt(work.dir, isolatedRunner);
    expect(commitsNotOn(git, ["origin/main", "origin/feat/x"])).toEqual({ ok: true, value: 0 });
    expect(commitsNotOn(git, ["origin/main"])).toEqual({ ok: true, value: 1 });
  });

  test("lists the paths of the tree's own non-merge commits beyond the excluded refs", () => {
    const work = fresh();
    work.git("checkout", "-q", "-b", "feat/x");
    work.write("src/x.ts", "x");
    work.commitAll("code");
    const head = work.git("rev-parse", "HEAD");
    work.write("docs/specs/a/notes.md", "n");
    work.commitAll("docs");
    const git = gitAt(work.dir, isolatedRunner);
    expect(ownCommitPaths(git, "HEAD", ["origin/main"])).toEqual({ ok: true, value: ["docs/specs/a/notes.md", "src/x.ts"] });
    expect(ownCommitPaths(git, "HEAD", [head, "origin/main"])).toEqual({ ok: true, value: ["docs/specs/a/notes.md"] });
    expect(ownCommitPaths(git, "HEAD", ["no-such-ref"]).ok).toBe(false);
  });
});
