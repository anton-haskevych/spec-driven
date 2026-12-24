import { afterEach, describe, expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { commitsNotOn, commitsOnNoRemote, ownCommitPaths, treeWork, uncommitted, unsavedPaths } from "../workspaces/changes";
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

  test("counts uncommitted paths: changed, new, both places of a moved one, and names git would quote", () => {
    const work = fresh();
    work.write("kept.txt", "1");
    work.write("old.txt", "1");
    work.commitAll("files");
    work.git("push", "-q", "origin", "main");
    work.write("kept.txt", "2");
    work.write("новий.txt", "x");
    work.git("mv", "old.txt", "new.txt");
    expect(workOf(work.dir)).toEqual({ ok: true, value: { ahead: 0, edited: 4 } });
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

describe("uncommitted", () => {
  test("lists code and spec docs alike, and a new folder as one entry", () => {
    const work = fresh();
    work.write("src/x.ts", "1");
    work.commitAll("code");
    work.write("src/x.ts", "2");
    work.write("docs/specs/a/research/phase-2/note.md", "n");
    expect(uncommitted(gitAt(work.dir, isolatedRunner))).toEqual({ ok: true, value: { paths: ["src/x.ts", "docs/"], tracked: ["src/x.ts"] } });
  });

  test("a moved file is gone from its old place, which counts as well", () => {
    const work = fresh();
    work.write("docs/specs/a/old.md", "a text that is long enough to be found again");
    work.commitAll("doc");
    work.git("mv", "docs/specs/a/old.md", "docs/specs/a/new.md");
    const moved = uncommitted(gitAt(work.dir, isolatedRunner));
    expect(moved.ok && moved.value.tracked.toSorted()).toEqual(["docs/specs/a/new.md", "docs/specs/a/old.md"]);
  });

  test("outside a repository is a failure, not an empty list", () => {
    expect(uncommitted(gitAt("/", isolatedRunner)).ok).toBe(false);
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

describe("unsavedPaths", () => {
  const DESIGN = "docs/specs/x/design.md";
  const unsavedOf = (dir: string, paths: string[]) => unsavedPaths(gitAt(dir, isolatedRunner), paths);

  test("an untracked doc in a new folder, then committed but on no remote, then pushed", () => {
    const work = fresh();
    work.write(DESIGN, "a");
    expect(unsavedOf(work.dir, [DESIGN])).toEqual({ ok: true, value: [DESIGN] });
    work.commitAll("design");
    expect(unsavedOf(work.dir, [DESIGN])).toEqual({ ok: true, value: [DESIGN] });
    work.git("push", "-q", "origin", "main");
    expect(unsavedOf(work.dir, [DESIGN])).toEqual({ ok: true, value: [] });
  });

  test("only the paths asked about: other unsaved files are not this session's", () => {
    const work = fresh();
    work.write(DESIGN, "a");
    work.write("docs/specs/y/design.md", "other session");
    work.write("src/app.ts", "code");
    expect(unsavedOf(work.dir, [DESIGN])).toEqual({ ok: true, value: [DESIGN] });
  });

  test("a repo with no remote has nothing to push: only uncommitted paths count", () => {
    const work = fresh();
    work.git("remote", "remove", "origin");
    work.write(DESIGN, "a");
    work.commitAll("design");
    expect(unsavedOf(work.dir, [DESIGN])).toEqual({ ok: true, value: [] });
  });

  test("a clean merge of pushed work isn't the session's; a doc resolved in an unpushed merge is", () => {
    const work = fresh();
    work.write(DESIGN, "one\n");
    work.write("docs/specs/x/technical.md", "one\n");
    work.commitAll("docs");
    work.git("push", "-q", "origin", "main");
    work.git("checkout", "-q", "-b", "side");
    work.write(DESIGN, "side\n");
    work.write("docs/specs/x/technical.md", "side\n");
    work.commitAll("side edit");
    work.git("push", "-q", "origin", "side");
    work.git("checkout", "-q", "main");
    work.write(DESIGN, "main\n");
    work.commitAll("main edit");
    work.git("push", "-q", "origin", "main");
    isolatedRunner.run(["git", "merge", "-q", "side", "--no-edit"], { cwd: work.dir });
    work.write(DESIGN, "both\n");
    work.commitAll("resolve");
    expect(unsavedOf(work.dir, ["docs/specs/x/technical.md"])).toEqual({ ok: true, value: [] });
    expect(unsavedOf(work.dir, [DESIGN])).toEqual({ ok: true, value: [DESIGN] });
  });

  test("outside a repository is a failure, not saved", () => {
    expect(unsavedOf("/", [DESIGN]).ok).toBe(false);
  });
});
