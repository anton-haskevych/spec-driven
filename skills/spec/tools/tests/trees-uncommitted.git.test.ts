import { specFiles } from "./join-fixtures";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { treesCommand } from "../commands/trees";
import { hasUncommittedChanges } from "../trees/uncommitted";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { cannedGh } from "./stub-runner";

describe("hasUncommittedChanges", () => {
  let repo: TestRepo;

  beforeAll(() => {
    repo = repoWithOrigin("spec-trees-uncommitted-");
    repo.write("README.md", "base");
    repo.commitAll("readme");
  });
  afterAll(() => repo.cleanup());

  test("a tree matching its last commit has none", () => {
    expect(hasUncommittedChanges(repo.addWorktree("clean", "feat/clean").dir, isolatedRunner)).toBe(false);
  });

  test("an edited tracked file or a new untracked file counts", () => {
    const edited = repo.addWorktree("edited", "feat/edited");
    edited.write("README.md", "edited, not committed");
    const added = repo.addWorktree("added", "feat/added");
    added.write("notes/scratch.md", "untracked");
    expect(hasUncommittedChanges(edited.dir, isolatedRunner)).toBe(true);
    expect(hasUncommittedChanges(added.dir, isolatedRunner)).toBe(true);
  });

  test("a tree it can't read counts as changed, so placement refuses rather than guesses", () => {
    expect(hasUncommittedChanges(join(repo.root, "missing"), isolatedRunner)).toBe(true);
  });
});

for (const mode of ["--apply", "--auto"]) {
  describe("trees prune " + mode, () => {
    let repo: TestRepo;
    let generated: WorkingCopy;
    const hidden = new Map<string, WorkingCopy>();

    beforeAll(() => {
      repo = repoWithOrigin("spec-index-prune-");
      mkdirSync(join(repo.root, "sessions"));
      const root = JSON.stringify(realpathSync(repo.root));
      repo.write(".git/spec-driven/local.md", "---\nworktrees:\n  root: " + root + "\n---\n");
      repo.write(".gitignore", "dist/\n");
      repo.write("tracked", "base");
      repo.write("package.json", "{}");
      for (const spec of ["generated", "assume-unchanged", "skip-worktree"]) {
        repo.write("docs/specs/" + spec + "/CLAUDE.md", "# Tool");
        for (const [path, text] of specFiles([{ id: "1", done: true, tasks: [["Built", true]] }]))
          repo.write("docs/specs/" + spec + "/" + path, text);
      }
      repo.commitAll("base");
      repo.git("push", "-q", "origin", "main");
      for (const name of ["assume-unchanged", "skip-worktree"]) {
        const tree = repo.addWorktree(name, "feat/" + name);
        tree.git("push", "-qu", "origin", "HEAD");
        tree.git("update-index", "--" + name, "tracked");
        tree.write("tracked", "hidden edit");
        hidden.set(name, tree);
      }
      generated = repo.addWorktree("z-generated", "feat/generated");
      generated.git("push", "-qu", "origin", "HEAD");
      generated.write("dist/bundle.js", "generated");
    });
    afterAll(() => repo.cleanup());

    test("keeps hidden edits and branches while removing a sibling with only ignored output", async () => {
      for (const tree of hidden.values()) expect(tree.git("status", "--porcelain")).toBe("");
      const prune = (spec: string) => treesCommand(repo.dir, mode === "--auto" ? ["prune", mode, "--wait", "--spec", spec] : ["prune", mode], {
        runner: isolatedRunner, home: repo.root, claudeHome: repo.root, env: {},
        asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]),
      });
      if (mode === "--auto") {
        for (const name of [...hidden.keys(), "generated"]) await prune(name);
      } else expect(await prune("generated")).toContain("it holds what is nowhere else: tracked");
      for (const [name, tree] of hidden) {
        expect(readFileSync(join(tree.dir, "tracked"), "utf8")).toBe("hidden edit");
        expect(repo.git("rev-parse", "refs/heads/feat/" + name)).toBe(repo.git("rev-parse", "HEAD"));
      }
      expect(existsSync(generated.dir)).toBeFalse();
      expect(repo.git("branch", "--list", "feat/generated")).toBe("");
    });
  });
}

describe("a finished folder goes only when nothing in it would be lost", () => {
  let repo: TestRepo;
  const trees = new Map<string, WorkingCopy>();
  // What each folder holds beside installed packages and a copy of the main folder's settings, and whether it is told.
  const HOLDS: Record<string, { files: Record<string, string>; named?: string; before?: (tree: WorkingCopy) => void }> = {
    nothing: { files: { "dist/bundle.js": "built", "node_modules/a/.env": "a package's own" } },
    settings: { files: { ".env.local": "KEY=changed" }, named: ".env.local" },
    database: { files: { "data/dev.sqlite": "rows" }, named: "data/dev.sqlite" },
    writing: { files: { "notes/plan.md": "mine" }, named: "notes/" },
    repository: { files: { "notes/own/.git/HEAD": "ref: refs/heads/main" }, named: "notes/" },
    built: { files: { "dist/bundle.js": "built", "dist/local.db": "rows" }, named: "dist/" },
    journal: { files: { "docs/journals/mine.md": "ignored by .git/info/exclude" }, named: "docs/journals/mine.md" },
    untracked: { files: { "work.ts": "never added" }, named: "work.ts" },
    "thrown-away": { files: {}, named: "lost.ts (in a commit that was thrown away)", before: (tree) => { commit(tree, "lost.ts", "mine"); tree.git("reset", "-q", "--hard", "HEAD~1"); } },
    // Nothing is lost by putting commits together, writing one anew or moving them.
    rewritten: {
      files: {}, before: (tree) => {
        commit(tree, "one.ts", "1"); commit(tree, "two.ts", "2");
        tree.git("reset", "-q", "--soft", "HEAD~2"); tree.git("commit", "-qm", "both");
        commit(tree, "one.ts", "1, better"); tree.write("one.ts", "1, best"); tree.git("commit", "-qa", "--amend", "-m", "best");
        tree.git("commit", "-q", "--allow-empty", "-m", "moved"); tree.git("rebase", "-q", "--force-rebase", "HEAD~2");
        tree.git("push", "-q", "origin", "HEAD:main");
      },
    },
  };

  const commit = (tree: WorkingCopy, path: string, text: string) => { tree.write(path, text); tree.git("add", path); tree.git("commit", "-qm", path); };

  beforeAll(() => {
    repo = repoWithOrigin("spec-only-copies-");
    mkdirSync(join(repo.root, "sessions"));
    repo.write(".git/spec-driven/local.md", "---\nworktrees:\n  root: " + JSON.stringify(realpathSync(repo.root)) + "\n---\n");
    repo.write(".gitignore", ".env*\n*.sqlite\nnotes/\ndist/\nnode_modules/\n");
    repo.write("package.json", "{}");
    for (const spec of Object.keys(HOLDS)) {
      repo.write("docs/specs/" + spec + "/CLAUDE.md", "# Tool");
      for (const [path, text] of specFiles([{ id: "1", done: true, tasks: [["Built", true]] }])) repo.write("docs/specs/" + spec + "/" + path, text);
    }
    repo.commitAll("base");
    repo.git("push", "-q", "origin", "main");
    repo.git("config", "status.showUntrackedFiles", "no");
    repo.write(".git/info/exclude", "docs/journals/mine.md\n");
    repo.write(".env.local", "KEY=1");
    for (const [name, { files, before }] of Object.entries(HOLDS)) {
      const tree = repo.addWorktree(name, "feat/" + name);
      before?.(tree);
      tree.git("push", "-qu", "origin", "HEAD");
      for (const [path, text] of Object.entries({ ".env.local": "KEY=1", "node_modules/a/index.js": "installed", ...files })) tree.write(path, text);
      trees.set(name, tree);
    }
  });
  afterAll(() => repo.cleanup());

  const prune = (...args: string[]) => treesCommand(repo.dir, ["prune", ...args], {
    runner: isolatedRunner, home: repo.root, claudeHome: repo.root, env: {}, asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]),
  });

  test("in the background, and the list says what each of the others holds", async () => {
    expect(await prune("--auto", "--wait")).toContain("Pruned 2 merged trees (nothing, rewritten)");
    const list = (await prune()).split("\n");
    for (const [name, { files, named }] of Object.entries(HOLDS)) {
      const { dir } = trees.get(name)!;
      expect(existsSync(dir), name).toBe(named !== undefined);
      expect(repo.git("branch", "--list", "feat/" + name) !== "", name).toBe(named !== undefined);
      if (!named) continue;
      for (const [path, text] of Object.entries(files)) expect(readFileSync(join(dir, path), "utf8")).toBe(text);
      expect(list.find((line) => line.includes("/" + name + " ")), name).toContain(named);
    }
  });
});
