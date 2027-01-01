import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { treesCommand } from "../commands/trees";
import type { RunOptions } from "../core/run";
import { placeTree, type PlaceDeps } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import type { Pin } from "../publish/snapshot";
import { followBase } from "../trees/freshness";
import { newerPlugin } from "./newer-plugin";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { storeMergedPull } from "./merged-pull";
import { tellHub } from "../workspaces/clone-hub";
import { gitAt } from "../core/git";
import { createTree, type Tree } from "./tree";

describe("trees place (real git)", () => {
  let repo: TestRepo;
  let claude: Tree;
  let home: string;
  const runner = { run: (argv: readonly string[], options?: RunOptions) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
  const deps = (sessionId = "me"): PlaceDeps => ({ runner, asyncRunner: isolatedAsyncRunner, claudeHome: claude.root, env: { CLAUDE_CODE_SESSION_ID: sessionId }, home });
  const phase = (pr: string) => `---\nneeds: []\npr: ${pr}\n---\n- [ ] item\n`;

  let initial: string;
  beforeAll(async () => {
    repo = repoWithOrigin("spec-trees-command-");
    home = realpathSync(repo.root);
    claude = createTree("spec-trees-claude-");
    repo.write(".gitignore", ".env\n");
    repo.write("docs/specs/a/CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write("docs/specs/a/progress.md", ["1 — One", "2 — Two", "3 — Three", "4 — Four", "5 — Five"].map((title, index) => `- [ ] Phase ${title} → \`phases/phase-${index + 1}.md\``).join("\n") + "\n");
    repo.write("docs/specs/a/phases/phase-1.md", phase("A"));
    repo.write("docs/specs/a/phases/phase-2.md", phase("A"));
    repo.write("docs/specs/a/phases/phase-3.md", phase("B"));
    for (const id of ["4", "5"]) repo.write(`docs/specs/a/phases/phase-${id}.md`, "---\nneeds: []\ncode: false\nwork: setup\n---\n- [ ] item\n");
    repo.write("docs/specs/_playbook/settings.md", "---\ngates:\n  bootstrap: bootstrap\n---\n");
    repo.commitAll("spec a");
    repo.git("push", "-q", "origin", "main");
    repo.write(".env", "SECRET=1");
    initial = await treesCommand(repo.dir, ["place", "a", "1"], deps());
  });
  afterEach(() => {
    rmSync(join(claude.root, "sessions", process.pid + ".json"), { force: true });
    rmSync(join(treePath(), "half-done.md"), { force: true });
  });
  afterAll(() => {
    repo.cleanup();
    claude.cleanup();
  });

  const treePath = () => join(home, "claude-worktrees", "work", "a-pr-a");

  test("first placement cuts the group's tree, copies .env, names the bootstrap gate and records the root", () => {
    expect(initial.split("\n")).toEqual([
      `Trees: ${join(home, "claude-worktrees", "work")} (default, no trees yet; say "put my trees in X" to change)`,
      `Tree: ${treePath()} · feat/a-pr-a · new branch from origin`,
      "Copied: .env",
      "Fresh tree: work through gate bootstrap (spec.ts gates --name bootstrap) before coding.",
    ]);
    expect(readFileSync(join(treePath(), ".env"), "utf8")).toBe("SECRET=1");
    expect(existsSync(join(repo.dir, ".git", "spec-driven", "local.md"))).toBe(true);
  });

  test("another phase of the same PR group lands in the same tree", async () => {
    expect(await treesCommand(repo.dir, ["place", "a", "2"], deps())).toBe(`Tree: ${treePath()} · feat/a-pr-a · existing`);
  });

  test("a babysitter's PR claim id places in its group's existing tree", async () => {
    expect(await placeTree({ spec: "a", phase: "pr-A", existingOnly: true }, placeDepsFor(repo.dir, deps()))).toEqual({ ok: true, value: { kind: "found", branch: "feat/a-pr-a", path: treePath() } });
  });

  const sessionInTree = (status: "busy" | "idle") =>
    claude.write(`sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: "other", cwd: treePath(), procStart: "start", status, name: "a execute 1", updatedAt: Date.now() }));

  test("a session mid-task in the tree makes it busy for everyone else", async () => {
    sessionInTree("busy");
    expect(await treesCommand(repo.dir, ["place", "a", "2"], deps())).toBe(`trees: ${treePath()} is busy, a execute 1 is mid-task there; not placed`);
    expect(await treesCommand(repo.dir, ["place", "a", "2"], deps("other"))).toBe(`Tree: ${treePath()} · feat/a-pr-a · existing`);
  });

  test("an idle session that left the tree clean doesn't hold it: it handed off and stayed open", async () => {
    sessionInTree("idle");
    expect(await treesCommand(repo.dir, ["place", "a", "2"], deps())).toBe(`Tree: ${treePath()} · feat/a-pr-a · existing`);
  });

  test("an idle session holds the tree while it has uncommitted changes", async () => {
    sessionInTree("idle");
    writeFileSync(join(treePath(), "half-done.md"), "not committed");
    expect(await treesCommand(repo.dir, ["place", "a", "2"], deps())).toBe(`trees: ${treePath()} is busy, a execute 1 left uncommitted changes there; not placed`);
  });

  test("a newer plugin that starts during the fetch prevents checkout creation", async () => {
    using newer = newerPlugin();
    const late: PlaceDeps["asyncRunner"] = { async run(argv, options) {
      const result = await isolatedAsyncRunner.run(argv, options);
      if (argv[1] === "fetch" && result.code === 0) newer.start();
      return result;
    } };
    const output = await treesCommand(repo.dir, ["place", "a", "3"], { ...deps(), asyncRunner: late });
    expect(output).toContain("older plugin");
    expect(repo.git("branch", "--list", "feat/a-pr-b")).toBe("");
    expect(existsSync(join(home, "claude-worktrees", "work", "a-pr-b"))).toBeFalse();
  });

  test("--json carries the placement; unknown phases are refused", async () => {
    const parsed = JSON.parse(await treesCommand(repo.dir, ["place", "a", "3", "--json"], deps()));
    expect(parsed.placement).toMatchObject({ kind: "added", branch: "feat/a-pr-b", how: "created", path: join(home, "claude-worktrees", "work", "a-pr-b") });
    expect(await treesCommand(repo.dir, ["place", "a", "9"], deps())).toBe("trees: phase 9 is not in a");
  });

  describe("a folder whose PR was squashed into main", () => {
    const branch = "feat/a-pr-b", folder = () => join(home, "claude-worktrees", "work", "a-pr-b");
    const git = (...args: string[]) => isolatedRunner.run(["git", ...args], { cwd: folder() }).stdout.trim();
    const place = (...more: string[]) => treesCommand(repo.dir, ["place", "a", "3", ...more], deps());
    const commit = (path: string, text: string) => {
      writeFileSync(join(folder(), path), text);
      git("add", path);
      git("commit", "-q", "-m", path + " " + text);
      return git("rev-parse", "HEAD");
    };
    const read = (path: string) => existsSync(join(folder(), path)) ? readFileSync(join(folder(), path), "utf8") : undefined;
    let first: string, shipped: string;
    // The last commit of the PR is somebody else's. Since the merge main changed a line of it and deleted one of its files.
    beforeAll(async () => {
      await place();
      first = commit("code.ts", "first\n");
      git("push", "-q", "origin", branch);
      const other = repo.clone("reviewer");
      other.git("checkout", "-q", branch);
      other.write("dropped.ts", "dropped\n");
      other.commitAll("second");
      other.git("push", "-q", "origin", `HEAD:${branch}`, "HEAD:refs/pull/7/head");
      shipped = other.git("rev-parse", "HEAD");
      other.git("checkout", "-q", "main");
      other.git("merge", "-q", "--squash", branch);
      other.commitAll("squashed (#7)");
      const merge = other.git("rev-parse", "HEAD");
      other.write("code.ts", "changed on main\n");
      rmSync(join(other.dir, "dropped.ts"));
      other.commitAll("main went on");
      other.git("push", "-q", "origin", "main");
      repo.git("pull", "-q", "origin", "main");
      tellHub(gitAt(repo.dir, isolatedRunner), (hub, project) => storeMergedPull(hub, project, branch, merge, shipped));
    });
    afterAll(() => {
      repo.git("worktree", "remove", "--force", folder());
      repo.git("branch", "-q", "-D", branch);
      repo.git("push", "-q", "origin", "--delete", branch);
    });
    const at = (commit: string) => {
      if (commit === shipped) git("fetch", "-q", "origin", branch);
      git("reset", "-q", "--hard", commit);
      git("clean", "-q", "-f");
    };

    test("starts again from main when origin deleted the branch and its folder is gone, with what somebody else shipped", async () => {
      at(first);
      repo.git("push", "-q", "origin", "--delete", branch);
      repo.git("worktree", "remove", "--force", folder());
      try {
        expect(await place()).toContain(`Tree: ${folder()} · ${branch} · new tree on the existing local branch · starts again from main after PR #7`);
        expect([git("diff", "--name-only", "origin/main", "HEAD"), git("merge-base", "--is-ancestor", shipped, "HEAD") === "" && git("rev-parse", "HEAD^1")]).toEqual(["", first]);
      } finally { repo.git("--git-dir", repo.origin, "update-ref", `refs/heads/${branch}`, shipped); }
    });

    test("starts again from main and keeps every later commit, once", async () => {
      at(shipped);
      const later = commit("later.ts", "later\n");
      expect(await place()).toBe(`Tree: ${folder()} · ${branch} · existing · starts again from main after PR #7, with the later commit`);
      expect([read("code.ts"), read("later.ts"), read("dropped.ts")]).toEqual(["changed on main\n", "later\n", undefined]);
      // The next PR shows one file, and the session's own commits stay the first line of history.
      expect([git("rev-parse", "HEAD^1"), git("diff", "--name-only", "origin/main", "HEAD"), git("status", "--porcelain")]).toEqual([later, "later.ts", ""]);
      expect(git("rev-list", "HEAD").split("\n")).toEqual(expect.arrayContaining([first, shipped, later]));
      const restarted = git("rev-parse", "HEAD");
      expect(await place()).toBe(`Tree: ${folder()} · ${branch} · existing`);
      expect(git("rev-parse", "HEAD")).toBe(restarted);
    });

    test("stays as it is when later commits clash with main, until somebody runs the command of that line", async () => {
      at(shipped);
      const later = commit("code.ts", "changed here\n"), said = await place();
      expect(said).toMatch(/Not up to date: PR #7 is merged, and later commits here clash with main in code\.ts\. Claim the phase, then run git merge [0-9a-f]{40} here and settle them before any other change\.$/);
      expect([git("rev-parse", "HEAD"), git("status", "--porcelain"), read("code.ts")]).toEqual([later, "", "changed here\n"]);
      git("merge", "-q", said.match(/git merge ([0-9a-f]+)/)![1]!);
      expect(git("status", "--porcelain")).toContain("UU code.ts");
      commit("code.ts", "settled\n");
      expect(await place()).toBe(`Tree: ${folder()} · ${branch} · existing`);
      expect([read("code.ts"), read("dropped.ts")]).toEqual(["settled\n", undefined]);
    });

    test("stays as it is with unsaved edits", async () => {
      at(shipped);
      writeFileSync(join(folder(), "code.ts"), "not committed\n");
      expect(await place()).toContain("Not up to date: PR #7 is merged, and this folder has unsaved edits. Claim the phase, look at them, commit what belongs to this work and place the phase again. They come along.");
      expect([git("rev-parse", "HEAD"), read("code.ts")]).toEqual([shipped, "not committed\n"]);
    });
  });

  describe("a folder that is behind its published branch", () => {
    const branch = "feat/a-pr-a";
    const inTree = (...args: string[]) => isolatedRunner.run(["git", ...args], { cwd: treePath() }).stdout.trim();
    let taras: ReturnType<TestRepo["clone"]>;
    const tarasPushes = (path: string) => {
      taras.write(path, path);
      taras.git("add", "-f", path);
      taras.git("commit", "-q", "-m", path);
      taras.git("push", "-q", "origin", branch);
      return taras.git("rev-parse", "HEAD");
    };

    beforeAll(() => {
      inTree("push", "-q", "origin", branch);
      taras = repo.clone("taras");
      taras.git("checkout", "-q", branch);
    });
    beforeEach(() => {
      inTree("fetch", "-q", "origin", branch);
      inTree("reset", "-q", "--hard", "origin/" + branch);
    });

    test("is brought up to date and says by how much", async () => {
      tarasPushes("one.md");
      const newest = tarasPushes("two.md");
      expect(await treesCommand(repo.dir, ["place", "a", "2"], deps())).toBe(`Tree: ${treePath()} · ${branch} · existing · brought up to date (+2 commits)`);
      expect(inTree("rev-parse", "HEAD")).toBe(newest);
    });

    test("keeps an ignored file that the newer commits would overwrite", async () => {
      const before = inTree("rev-parse", "HEAD");
      const newest = tarasPushes(".env");
      expect(await treesCommand(repo.dir, ["place", "a", "2"], deps())).toBe([
        `Tree: ${treePath()} · ${branch} · existing`,
        `Not up to date: 1 commit on origin/${branch} is missing here, because files here are in the way (.env). The folder was left alone.`,
      ].join("\n"));
      expect(inTree("rev-parse", "HEAD")).toBe(before);
      expect(readFileSync(join(treePath(), ".env"), "utf8")).toBe("SECRET=1");
      rmSync(join(treePath(), ".env"));
      await treesCommand(repo.dir, ["place", "a", "2"], deps());
      expect(inTree("rev-parse", "HEAD")).toBe(newest);
    });

    test("stays when it has unsaved edits, or commits of its own that nobody published", async () => {
      tarasPushes("three.md");
      const before = inTree("rev-parse", "HEAD");
      writeFileSync(join(treePath(), "half-done.md"), "not committed");
      const place = () => treesCommand(repo.dir, ["place", "a", "2"], deps());
      expect(await place()).toContain(`Not up to date: 1 commit on origin/${branch} is missing here, because it has unsaved edits.`);
      expect(inTree("rev-parse", "HEAD")).toBe(before);
      rmSync(join(treePath(), "half-done.md"));
      inTree("commit", "-q", "--allow-empty", "-m", "never pushed");
      const own = inTree("rev-parse", "HEAD");
      expect(await place()).toContain(`because it also has 1 commit of its own. Merge origin/${branch} here before you change anything.`);
      expect(inTree("rev-parse", "HEAD")).toBe(own);
    });

    test("stays when a session starts working there during the fetch", async () => {
      tarasPushes("four.md");
      const before = inTree("rev-parse", "HEAD");
      const slow: PlaceDeps["asyncRunner"] = { async run(argv, options) {
        const result = await isolatedAsyncRunner.run(argv, options);
        if (argv[1] === "fetch") sessionInTree("busy");
        return result;
      } };
      expect(await treesCommand(repo.dir, ["place", "a", "2"], { ...deps(), asyncRunner: slow })).toContain("is busy, a execute 1 is mid-task there");
      expect(inTree("rev-parse", "HEAD")).toBe(before);
    });

    test("says when origin can't be asked, and nothing when the branch was never published", async () => {
      expect(await treesCommand(repo.dir, ["place", "a", "3"], deps())).not.toContain("Not up to date");
      repo.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
      try {
        expect(await treesCommand(repo.dir, ["place", "a", "2"], deps())).toContain(`Not checked for newer commits: origin/${branch} could not be read (`);
      } finally { repo.git("remote", "set-url", "origin", repo.origin); }
    });
  });

  describe("the own folder of a setup phase", () => {
    const place = (id: string) => treesCommand(repo.dir, ["place", "a", id], deps());
    const folder = (id: string) => join(home, "claude-worktrees", "work", "a-work-" + id);
    const git = (id: string, ...args: string[]) => {
      const { code, stdout, stderr } = isolatedRunner.run(["git", ...args], { cwd: folder(id) });
      if (code !== 0) throw new Error(stderr);
      return stdout.trim();
    };
    const head = (id: string) => git(id, "rev-parse", "HEAD");
    const commitOnMain = (path: string) => {
      repo.write(path, path);
      repo.git("add", "-f", path);
      repo.git("commit", "-q", "-m", path);
      repo.git("push", "-q", "origin", "main");
      return repo.git("rev-parse", "HEAD");
    };

    test("follows main at every start, also when only its branch is left, until it has a commit of its own", async () => {
      expect(await place("4")).toContain(`Tree: ${folder("4")} · work/a/4 · new branch from origin`);
      const second = commitOnMain("second.md");
      expect(await place("4")).toBe(`Tree: ${folder("4")} · work/a/4 · existing · brought up to date (+1 commit)`);
      expect(head("4")).toBe(second);
      repo.git("worktree", "remove", "--force", folder("4"));
      const third = commitOnMain("third.md");
      expect(await place("4")).toContain("new tree on the existing local branch");
      expect(head("4")).toBe(third);
      git("4", "commit", "-q", "--allow-empty", "-m", "a note");
      const own = head("4");
      commitOnMain("fourth.md");
      expect(await place("4")).toContain("Not up to date: 1 commit on origin/main is missing here, because it also has 1 commit of its own. Merge origin/main here before you change anything.");
      expect(head("4")).toBe(own);
    });

    describe("whose shared branch was squashed into main and deleted", () => {
      const absent: Pin = { ok: false, reason: "no such branch", absent: true };
      let shared: string, main: string;
      beforeAll(async () => {
        await place("5");
        git("5", "checkout", "-q", "--detach");
        git("5", "commit", "-q", "--allow-empty", "-m", "on the shared branch");
        shared = head("5");
        main = commitOnMain("squashed.md");
      });
      beforeEach(() => {
        git("5", "checkout", "-q", "-f", "--detach", shared);
        git("5", "branch", "-D", "-q", "work/a/5");
        git("5", "update-ref", "-d", "refs/remotes/origin/work/a/5");
        git("5", "checkout", "-q", "-b", "work/a/5", shared);
        rmSync(join(folder("5"), "squashed.md"), { force: true });
      });
      const follow = (published: Pin = absent) => followBase({ path: folder("5"), branch: "work/a/5" }, { branch: "main", tip: { ok: true, value: main } }, published, () => undefined, isolatedRunner);

      test("goes to main", () => {
        expect(follow()).toMatchObject({ kind: "moved" });
        expect([head("5"), git("5", "branch", "--show-current"), git("5", "status", "--porcelain")]).toEqual([main, "work/a/5", ""]);
        expect(isolatedRunner.run(["git", "config", "branch.work/a/5.merge"], { cwd: folder("5") }).stdout).toBe("");
        // Moved once, it can move again.
        main = commitOnMain("later.md");
        expect(follow()).toMatchObject({ kind: "moved", commits: 1 });
      });

      test.each([
        ["it has a commit that nobody published", () => { git("5", "commit", "-q", "--allow-empty", "-m", "own"); }, absent],
        ["its branch was published", () => {}, { ok: true, value: "published" } as Pin],
        ["it was taken over from origin, which deleted it since", () => {
          git("5", "update-ref", "refs/remotes/origin/work/a/5", shared);
          git("5", "checkout", "-q", "--detach");
          git("5", "branch", "-D", "-q", "work/a/5");
          git("5", "checkout", "-q", "-b", "work/a/5", "origin/work/a/5");
          git("5", "update-ref", "-d", "refs/remotes/origin/work/a/5");
        }, absent],
        ["origin deleted what this clone knows of", () => { git("5", "update-ref", "refs/remotes/origin/work/a/5", shared); }, absent],
        ["somebody set it to a commit by hand", () => {
          git("5", "checkout", "-q", "--detach");
          git("5", "commit", "-q", "--allow-empty", "-m", "made on no branch");
          git("5", "checkout", "-q", "-B", "work/a/5", "HEAD");
        }, absent],
        ["origin could not say whether it was", () => {}, { ok: false, reason: "offline" } as Pin],
      ])("stays when %s", (_name, prepare, published) => {
        prepare();
        const before = head("5");
        expect(follow(published)).toMatchObject({ kind: "behind", base: "main", merge: true });
        expect(head("5")).toBe(before);
      });

      test("stays when an ignored file is in the way", () => {
        writeFileSync(join(repo.dir, ".git", "info", "exclude"), "squashed.md\n");
        writeFileSync(join(folder("5"), "squashed.md"), "mine");
        expect(follow()).toMatchObject({ kind: "behind", base: "main", why: "files here are in the way (squashed.md)" });
        expect([head("5"), readFileSync(join(folder("5"), "squashed.md"), "utf8")]).toEqual([shared, "mine"]);
      });
    });
  });
});
