import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { prepareDocs } from "../commands/publish-docs";
import { resolveDocsReport } from "../commands/resolve-docs";
import { deliverDocuments } from "../publish/delivery";
import { documentNotice } from "../publish/doc-queue";
import { fromHub } from "../workspaces/clone-hub";
import type { Runner } from "../core/run";
import { pushResolution, resolveDocs, type Resolution } from "../publish/resolve-docs";
import { branchSide, mainSide } from "../publish/resolve-docs-sides";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";

export function resolutionCases(realGitWithHook: (matches: (argv: readonly string[]) => boolean, onCall: () => void) => Runner) {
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

    test("main checkout: a named conflict keeps its original scope and leaves shared main alone", () => {
      repo.write(DESIGN, "budget 110\n");
      repo.write("code.ts", "local");
      const companion = "docs/specs/_ledger/lesson.md";
      repo.write(companion, "keep this");
      repo.commitAll("[review] a");
      const tip = originMain();
      const resolve = (...args: string[]) => resolveDocsReport(repo.dir, args, {
        runner: isolatedRunner, home: repo.root, now: new Date(), env: { CLAUDE_CODE_SESSION_ID: "s1" },
      });
      expect(prepareDocs(repo.dir, ["a", "--also", companion], isolatedRunner, "s1")().report).toContain("saved on this computer");
      const notice = fromHub(gitAt(repo.dir, isolatedRunner), (hub, project) => {
        deliverDocuments(hub, project, isolatedRunner);
        return documentNotice(project, "a").join("\n");
      });
      expect(notice).toContain("diverged on main in " + DESIGN);
      expect(notice).toEndWith("spec.ts resolve-docs a");
      expect(originMain()).toBe(tip);
      repo.write(companion, "later");
      repo.commitAll("newer lesson");
      const conflict = resolve("a");
      const resume = conflict.split("spec.ts resolve-docs ").at(-1)!.split(" ");
      expect(resume).toEqual(["a", "--push"]);
      const tree = repo.git("worktree", "list", "--porcelain").split("\n").find(line => line.endsWith(".resolve-docs-s1"))!.slice(9);
      expect(resolve("a", "--push")).toEndWith("spec.ts resolve-docs a --push");
      const extra = "docs/specs/b.md";
      writeFileSync(join(tree, extra), "other");
      repo.git("-C", tree, "add", extra);
      resolveWith(tree, "budget 110 (was 150)\n");
      const refused = resolve("a", "--push");
      expect(refused).toContain("outside the selected documents");
      expect(refused).toEndWith("spec.ts resolve-docs a --push");
      expect(originMain()).toBe(tip);
      repo.git("-C", tree, "rm", extra);
      repo.git("-C", tree, "commit", "-m", "remove unrelated edit");
      expect(resolve("--push")).toContain("owner or source changed");
      expect(originMain()).toBe(tip);
      repo.write(DESIGN, "later");
      repo.commitAll("later");
      const local = repo.git("rev-parse", "HEAD");
      const result = resolve(...resume);
      expect(result).toContain("Resolved: docs on main (" + originMain().slice(0, 7) + ")");
      expect(repo.git("show", "origin/main:" + DESIGN)).toBe("budget 110 (was 150)");
      expect(repo.git("show", "origin/main:" + companion)).toBe("keep this");
      expect(repo.git("show", "-s", "--format=%P", "origin/main")).toBe(tip);
      expect(repo.git("rev-parse", "HEAD")).toBe(local);
    }, 30000);

    test("main checkout with code on main is refused before any tree is cut", () => {
      repo.write("src/app.ts", "code on main\n");
      repo.commitAll("oops");
      expect(resolveDocs(setup())).toMatchObject({ kind: "refused", reason: expect.stringContaining("not pushing code to main") });
      expect(existsSync(join(repo.root, "trees"))).toBe(false);
    });
  });
}
