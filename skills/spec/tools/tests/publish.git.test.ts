import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { publishDocs } from "../publish/publish";
import { pushResolution, resolveDocs, type Resolution } from "../publish/resolve-docs";
import { branchSide, mainSide } from "../publish/resolve-docs-sides";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";

const INDEX = "docs/specs/a/ledger/INDEX.md";

function realGitWithHook(matches: (argv: readonly string[]) => boolean, onCall: () => void): Runner {
  return { run: (argv, options) => (matches(argv) && onCall(), isolatedRunner.run(argv, options)) };
}
const isMergeTree = (argv: readonly string[]) => argv[1] === "merge-tree";

describe("publishDocs (real git)", () => {
  let repo: TestRepo;
  let other: WorkingCopy;

  beforeEach(() => {
    repo = repoWithOrigin("spec-publish-");
    repo.write(".gitattributes", "docs/specs/**/INDEX.md merge=union\n");
    repo.write(INDEX, "- a\n");
    repo.write("docs/specs/a/progress.md", "- [ ] Phase 1\n");
    repo.write("docs/specs/a/design.md", "budget 100\n");
    repo.commitAll("spec a");
    repo.git("push", "-q", "origin", "main");
    other = repo.clone("other");
    repo.git("checkout", "-q", "-b", "feat");
  });

  afterEach(() => repo.cleanup());

  const onOrigin = (path: string) => repo.git("--git-dir", repo.origin, "show", `main:${path}`);
  const originMain = () => repo.git("--git-dir", repo.origin, "rev-parse", "main");
  const mainMoves = (path: string, text: string) => {
    other.git("pull", "-q", "--no-rebase", "origin", "main");
    other.write(path, text);
    other.commitAll(`main edits ${path}`);
    other.git("push", "-q", "origin", "main");
  };
  const publish = (runner: Runner = isolatedRunner) => publishDocs(gitAt(repo.dir, runner), { defaultBranch: "main", spec: "a" });

  test("lands only spec docs on main, unions INDEX rows, and merges the snapshot back as a no-op", () => {
    repo.write(INDEX, "- a\n- b\n");
    repo.write("docs/specs/a/progress.md", "- [x] Phase 1\n");
    repo.write("src/app.ts", "branch code\n");
    repo.commitAll("work");
    mainMoves(INDEX, "- a\n- c\n");
    const before = originMain();

    const outcome = publish();
    if (!outcome.ok || outcome.value.kind !== "published") throw new Error(JSON.stringify(outcome));
    expect(outcome.value.files).toEqual([INDEX, "docs/specs/a/progress.md"]);
    expect(outcome.value.main).toBe(before);
    expect(outcome.value.snapshotMerged).toEqual({ ok: true, value: undefined });
    expect(onOrigin(INDEX).split("\n").sort()).toEqual(["- a", "- b", "- c"]);
    expect(onOrigin("docs/specs/a/progress.md")).toBe("- [x] Phase 1");
    expect(() => onOrigin("src/app.ts")).toThrow();
    expect(repo.git("diff", "HEAD^1", "HEAD")).toBe("");

    mainMoves(INDEX, "- a\n- b\n- c\n- f\n");
    repo.git("merge", "-q", "--no-edit", "origin/main");
    repo.write("docs/specs/a/progress.md", "- [x] Phase 1\n- [ ] Phase 2\n");
    repo.commitAll("more");
    const second = publish();
    expect(second.ok && second.value.kind).toBe("published");
    expect(onOrigin(INDEX).split("\n").sort()).toEqual(["- a", "- b", "- c", "- f"]);
  });

  test("refuses when main edited the same line (the $150 case) and pushes nothing", () => {
    mainMoves("docs/specs/a/design.md", "budget 150\n");
    repo.write("docs/specs/a/design.md", "budget 120\n");
    repo.commitAll("branch budget");
    const before = originMain();

    const outcome = publish();
    expect(outcome).toEqual({ ok: false, reason: "diverged on main in docs/specs/a/design.md; docs not on main — run spec.ts resolve-docs" });
    expect(originMain()).toBe(before);
  });

  test("main moving after the pin is caught by the push and rebuilt once on the new tip", () => {
    repo.write("docs/specs/a/progress.md", "- [x] Phase 1\n");
    repo.commitAll("tick");
    let moved = 0;
    const outcome = publish(realGitWithHook(isMergeTree, () => moved++ === 0 && mainMoves("src/other.ts", "x\n")));
    expect(outcome.ok && outcome.value.kind).toBe("published");
    expect(onOrigin("src/other.ts")).toBe("x");
    expect(onOrigin("docs/specs/a/progress.md")).toBe("- [x] Phase 1");
  });

  test("stops after one rebuild when main keeps moving", () => {
    repo.write("docs/specs/a/progress.md", "- [x] Phase 1\n");
    repo.commitAll("tick");
    let n = 0;
    const outcome = publish(realGitWithHook(isMergeTree, () => mainMoves(`src/race-${n++}.ts`, "x\n")));
    expect(outcome.ok).toBe(false);
    expect(!outcome.ok && outcome.reason).toStartWith("main moved twice while publishing");
    expect(n).toBe(2);
  });

  test("any other rejection stops at once, without a rebuild", () => {
    const hook = join(repo.origin, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\necho 'protected branch' >&2\nexit 1\n");
    chmodSync(hook, 0o755);
    repo.write("docs/specs/a/progress.md", "- [x] Phase 1\n");
    repo.commitAll("tick");
    let mergeTrees = 0;
    const outcome = publish(realGitWithHook(isMergeTree, () => mergeTrees++));
    expect(outcome.ok).toBe(false);
    expect(!outcome.ok && outcome.reason).toContain("protected branch");
    expect(mergeTrees).toBe(1);
  });

  test("publishes cleanly after merging a main that holds another branch's snapshot", () => {
    repo.write("docs/specs/a/progress.md", "- [x] Phase 1\n");
    repo.commitAll("tick a");
    expect(publish().ok).toBe(true);

    other.git("pull", "-q", "--no-rebase", "origin", "main");
    other.git("checkout", "-q", "-b", "feat-b", "HEAD~1");
    other.write("docs/specs/b/progress.md", "- [ ] Phase 1\n");
    other.commitAll("spec b");
    other.git("merge", "-q", "--no-edit", "origin/main");
    other.write("docs/specs/b/progress.md", "- [x] Phase 1\n");
    other.commitAll("tick b");

    const outcome = publishDocs(gitAt(other.dir, isolatedRunner), { defaultBranch: "main", spec: "b" });
    if (!outcome.ok || outcome.value.kind !== "published") throw new Error(JSON.stringify(outcome));
    expect(outcome.value.files).toEqual(["docs/specs/b/progress.md"]);
    expect(onOrigin("docs/specs/a/progress.md")).toBe("- [x] Phase 1");
  });

  test("a deleted document goes from main too, also when the branch did nothing else, and only once", () => {
    repo.git("rm", "-q", "docs/specs/a/design.md");
    repo.commitAll("design is gone");
    const outcome = publish();
    if (!outcome.ok || outcome.value.kind !== "published") throw new Error(JSON.stringify(outcome));
    expect(outcome.value).toMatchObject({ files: [], deleted: ["docs/specs/a/design.md"] });
    expect(() => onOrigin("docs/specs/a/design.md")).toThrow();
    expect(onOrigin("docs/specs/a/progress.md")).toBe("- [ ] Phase 1");
    expect(publish()).toMatchObject({ ok: true, value: { kind: "nothing" } });
  });

  test("a document deleted here and edited on main is a conflict, and main keeps it", () => {
    repo.git("rm", "-q", "docs/specs/a/design.md");
    repo.commitAll("design is gone");
    mainMoves("docs/specs/a/design.md", "budget 150\n");
    const before = originMain();
    expect(publish()).toMatchObject({ ok: false, reason: expect.stringContaining("diverged on main in docs/specs/a/design.md") });
    expect(originMain()).toBe(before);
  });

  test("nothing changed since the last publish → nothing pushed", () => {
    repo.write("src/app.ts", "code only\n");
    repo.commitAll("code");
    const before = originMain();
    expect(publish()).toEqual({ ok: true, value: { kind: "nothing", main: before } });
    expect(originMain()).toBe(before);
  });
});

describe("resolveDocs (real git): a docs conflict lands on main from a throwaway tree", () => {
  let repo: TestRepo;
  let other: WorkingCopy;
  const DESIGN = "docs/specs/a/design.md";

  beforeEach(() => {
    repo = repoWithOrigin("spec-resolve-");
    repo.write(DESIGN, "budget 100\n");
    repo.commitAll("spec a");
    repo.git("push", "-q", "origin", "main");
    other = repo.clone("other");
    other.write(DESIGN, "budget 150\n");
    other.commitAll("main edits the budget");
    other.git("push", "-q", "origin", "main");
  });

  afterEach(() => repo.cleanup());

  const originMain = () => repo.git("--git-dir", repo.origin, "rev-parse", "main");
  const setup = (runner: Runner = isolatedRunner) => {
    const git = gitAt(repo.dir, runner);
    const branch = repo.git("branch", "--show-current");
    const side = branch === "main" ? mainSide(git, "main") : branchSide(git, branch, "main", "a");
    return { clone: repo.dir, runner, git, gitIn: (dir: string) => gitAt(dir, runner), defaultBranch: "main", treesRoot: join(repo.root, "trees"), session: "s1", side, gate: () => undefined, now: new Date() };
  };
  const conflictIn = (resolution: Resolution) => {
    if (resolution.kind !== "conflict") throw new Error(JSON.stringify(resolution));
    return resolution;
  };
  const resolveWith = (tree: string, text: string) => {
    writeFileSync(join(tree, DESIGN), text);
    isolatedRunner.run(["git", "commit", "-q", "-a", "--no-edit"], { cwd: tree });
  };
  const branchBudget = () => {
    repo.git("checkout", "-q", "-b", "feat");
    repo.write(DESIGN, "budget 120\n");
    repo.commitAll("branch budget");
  };

  test("feature branch: origin stays first parent, the tree goes, the branch takes the resolution", () => {
    branchBudget();
    const tip = originMain();
    const conflict = conflictIn(resolveDocs(setup()));
    expect(conflict).toMatchObject({ round: 1, paths: [join(conflict.tree, DESIGN)] });
    expect(conflictIn(resolveDocs(setup()))).toEqual(conflict);

    resolveWith(conflict.tree, "budget 120 (was 150)\n");
    const pushed = pushResolution(setup());
    expect(pushed).toMatchObject({ kind: "pushed", caughtUp: { ok: true, value: { checkout: "feat" } } });
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "main^1")).toBe(tip);
    expect(repo.git("--git-dir", repo.origin, "show", `main:${DESIGN}`)).toBe("budget 120 (was 150)");
    expect(existsSync(conflict.tree)).toBe(false);
    expect(repo.git("branch", "--list", "spec-driven/*")).toBe("");
    expect(repo.git("show", `HEAD:${DESIGN}`)).toBe("budget 120 (was 150)");
    expect(repo.git("diff", "--name-only", "origin/main", "HEAD")).toBe("");
  });

  test.each([
    ["it stays gone", "gone"],
    ["main's edit wins", "kept"],
  ])("a document deleted on the branch and edited on main: %s, on main and on the branch", (_, choice) => {
    repo.git("checkout", "-q", "-b", "feat");
    repo.git("rm", "-q", DESIGN);
    repo.commitAll("design is gone");
    const { tree } = conflictIn(resolveDocs(setup()));
    if (choice === "gone") {
      rmSync(join(tree, DESIGN));
      isolatedRunner.run(["git", "commit", "-q", "-a", "--no-edit"], { cwd: tree });
    } else resolveWith(tree, "budget 150\n");

    expect(pushResolution(setup())).toMatchObject({ kind: "pushed", caughtUp: { ok: true } });
    const documents = () => repo.git("ls-tree", "-r", "--name-only", "HEAD", "docs").split("\n").filter(Boolean);
    expect(documents()).toEqual(choice === "gone" ? [] : [DESIGN]);
    expect(repo.git("diff", "--name-only", "origin/main", "HEAD")).toBe("");
  });

  test("a code edit made during the resolution is refused at --push", () => {
    branchBudget();
    const before = originMain();
    const { tree } = conflictIn(resolveDocs(setup()));
    writeFileSync(join(tree, "src.ts"), "code\n");
    isolatedRunner.run(["git", "add", "src.ts"], { cwd: tree });
    resolveWith(tree, "budget 135\n");

    expect(pushResolution(setup())).toEqual({ kind: "refused", reason: `the resolution changes src.ts, outside spec docs — nothing pushed; take that out in ${tree}, commit, then spec.ts resolve-docs --push` });
    expect(originMain()).toBe(before);
    // Nobody else has the resolution, and a day later it still is somebody's.
    expect(conflictIn(resolveDocs(setup()))).toMatchObject({ tree });
    resolveDocs({ ...setup(), session: "s2", now: new Date(Date.now() + 25 * 60 * 60_000) });
    expect(readFileSync(join(tree, DESIGN), "utf8")).toBe("budget 135\n");
    isolatedRunner.run(["git", "rm", "-q", "src.ts"], { cwd: tree });
    isolatedRunner.run(["git", "commit", "-q", "-m", "only documents"], { cwd: tree });
    expect(pushResolution(setup())).toMatchObject({ kind: "pushed" });
    expect(existsSync(tree)).toBe(false);
  });

  test("a lost lease is the next round: re-merged onto origin's new tip, then pushed", () => {
    branchBudget();
    const { tree } = conflictIn(resolveDocs(setup()));
    resolveWith(tree, "budget 130\n");
    let raced = false;
    const racing = realGitWithHook((argv) => !raced && argv.some((arg) => arg.startsWith("--force-with-lease")), () => {
      raced = true;
      other.write("docs/specs/b/notes.md", "b\n");
      other.commitAll("main moves");
      other.git("push", "-q", "origin", "main");
    });

    expect(pushResolution(setup(racing))).toEqual({ kind: "conflict", tree, paths: [], round: 2 });
    const moved = originMain();
    expect(pushResolution(setup())).toMatchObject({ kind: "pushed" });
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "main^1")).toBe(moved);
    expect(repo.git("--git-dir", repo.origin, "show", `main:${DESIGN}`)).toBe("budget 130");
  });

  test("main checkout: local main's docs commit is the side; the checkout fast-forwards after", () => {
    repo.write(DESIGN, "budget 110\n");
    repo.commitAll("[review] a");
    const { tree } = conflictIn(resolveDocs(setup()));
    resolveWith(tree, "budget 110 (was 150)\n");

    expect(pushResolution(setup())).toMatchObject({ kind: "pushed", caughtUp: { ok: true, value: { checkout: "main" } } });
    expect(repo.git("rev-parse", "HEAD")).toBe(originMain());
  });

  test("main checkout with code on main is refused before any tree is cut", () => {
    repo.write("src/app.ts", "code on main\n");
    repo.commitAll("oops");
    expect(resolveDocs(setup())).toMatchObject({ kind: "refused", reason: expect.stringContaining("not pushing code to main") });
    expect(existsSync(join(repo.root, "trees"))).toBe(false);
  });
});
