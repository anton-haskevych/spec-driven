import { specFiles } from "./join-fixtures";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { treesCommand } from "../commands/trees";
import { gitAt } from "../core/git";
import { applyPrune } from "../trees/prune";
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

test("a filesystem monitor that never answers cannot hang a removal", () => {
  const repo = repoWithOrigin("spec-monitor-");
  try {
    repo.write("tracked", "base");
    repo.commitAll("base");
    const { dir } = repo.addWorktree("monitored", "feat/monitored");
    const asked = join(repo.root, "asked");
    const monitor = join(repo.root, "monitor");
    writeFileSync(monitor, `#!/bin/sh\ntouch "${asked}"\nsleep 1\n`, { mode: 0o755 });
    repo.git("config", "core.fsmonitor", monitor);
    isolatedRunner.run(["git", "status"], { cwd: dir });
    expect(existsSync(asked)).toBeTrue();
    rmSync(asked);
    const candidate = { path: realpathSync(dir), branch: "feat/monitored", head: repo.git("rev-parse", "feat/monitored"), evidence: "merged" };
    expect(applyPrune(gitAt(repo.dir, isolatedRunner), [candidate], () => undefined)).toEqual([{ path: candidate.path, branch: candidate.branch }]);
    expect(existsSync(asked)).toBeFalse();
    expect(existsSync(dir)).toBeFalse();
  } finally { repo.cleanup(); }
}, 20_000);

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
        for (const name of hidden.keys()) expect(await prune(name)).toContain("index may hide edits");
        await prune("generated");
      } else expect(await prune("generated")).toContain("index may hide edits");
      for (const [name, tree] of hidden) {
        expect(readFileSync(join(tree.dir, "tracked"), "utf8")).toBe("hidden edit");
        expect(repo.git("rev-parse", "refs/heads/feat/" + name)).toBe(repo.git("rev-parse", "HEAD"));
      }
      expect(existsSync(generated.dir)).toBeFalse();
      expect(repo.git("branch", "--list", "feat/generated")).toBe("");
    });
  });
}
