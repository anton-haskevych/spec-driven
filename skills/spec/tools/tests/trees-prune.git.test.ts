import { gitAt } from "../core/git";
import { headsOnMain } from "../workspaces/history";
import { laneTreeFacts } from "../trees/lane-facts";
import { ownTreeFacts } from "../trees/own-tree-facts";
import { change } from "../hub/change";
import { inHub } from "../hub/open";
import { keepFolder } from "../trees/folder-turn";
import { newerPlugin } from "./newer-plugin";
import { specFiles } from "./join-fixtures";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { treesCommand } from "../commands/trees";
import type { RunOptions } from "../core/run";
import type { PlaceDeps } from "../trees/place";
import { valueOf } from "./hub-fixture";
import { holdInHub } from "./claims-in-hub";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { cannedGh } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const recordTreeRoot = (repo: TestRepo, root: string) => repo.write(".git/spec-driven/local.md", `---\nworktrees:\n  root: ${JSON.stringify(root)}\n---\n`);

const freeFolders = () => valueOf(inHub((hub) => change(hub, (db) => ({ ok: true, value: db.run("DELETE FROM leases WHERE name LIKE 'folder %'"), events: "bookkeeping" }))));

describe("trees prune (real git, gh stubbed)", () => {
  let repo: TestRepo;
  let claude: Tree;
  let squashedHead: string;
  let elsewhere: string;
  let late: WorkingCopy;
  const runner = { run: (argv: readonly string[], options?: RunOptions) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
  const deps = (gh: string): PlaceDeps => ({
    runner,
    asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh", "pr", "list"], { stdout: gh }]]),
    claudeHome: claude.root,
    env: { CLAUDE_CODE_SESSION_ID: "me" },
    home: repo.root,
  });
  const at = (name: string) => join(realpathSync(repo.root), name);

  beforeAll(() => {
    repo = repoWithOrigin("spec-trees-prune-");
    claude = createTree("spec-trees-prune-claude-");
    elsewhere = realpathSync(mkdtempSync(join(tmpdir(), "spec-trees-prune-elsewhere-")));
    recordTreeRoot(repo, realpathSync(repo.root));
    repo.write("docs/specs/_playbook/settings.md", "---\nboard:\n  record: off\n---\n");
    repo.write("docs/specs/ff/CLAUDE.md", "# Tool");
    for (const [file, text] of specFiles([{ id: "1", done: true, tasks: [["Built", true]] }]))
      repo.write("docs/specs/ff/" + file, text);
    repo.write("README.md", "tracked");
    repo.commitAll("a tracked file to edit");
    repo.git("push", "-q", "origin", "main");
    const ff = repo.addWorktree("ff", "feat/ff");
    ff.write("ff.md", "x");
    ff.commitAll("fast-forwarded into main");
    ff.git("push", "-q", "origin", "HEAD:main");
    const squashed = repo.addWorktree("squashed", "feat/squashed");
    squashed.write("s.md", "x");
    squashed.commitAll("squash-merged as #8");
    squashedHead = squashed.git("rev-parse", "HEAD");
    const unpushed = repo.addWorktree("unpushed", "feat/unpushed");
    unpushed.write("u.md", "x");
    unpushed.commitAll("never pushed");
    const dirty = repo.addWorktree("dirty", "feat/dirty");
    dirty.write("README.md", "edited, not committed");
    dirty.git("push", "-q", "-u", "origin", "feat/dirty");
    const scratch = repo.addWorktree("scratch", "feat/scratch");
    scratch.write("notes.md", "untracked");
    scratch.git("push", "-q", "-u", "origin", "feat/scratch");
    late = repo.addWorktree("aaa", "feat/late");
    repo.addWorktree("fresh", "feat/fresh");
    repo.git("worktree", "add", "-q", "-b", "me/chat", join(elsewhere, "chat"));
    repo.git("push", "-q", "-u", "origin", "me/chat");
    repo.addWorktree("busy", "feat/busy");
    const claimed = repo.addWorktree("claimed", "feat/claimed");
    holdInHub(gitAt(repo.dir, isolatedRunner), { spec: "x", phase: "2", sessionId: "gone-session", workspace: realpathSync(claimed.dir), claimedAt: new Date().toISOString() });
    claude.write(`sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: "other", cwd: at("busy"), procStart: "start", status: "idle", name: "x execute 1", updatedAt: Date.now() }));
  });
  afterAll(() => {
    repo.cleanup();
    claude.cleanup();
    rmSync(elsewhere, { recursive: true, force: true });
  });

  const merged = () => JSON.stringify([{ number: 8, headRefName: "feat/squashed", headRefOid: squashedHead }]);

  test("lists merged trees nobody is in, with their evidence; leaves out unpushed, claimed, open, fresh and other tools' ones", async () => {
    expect((await treesCommand(repo.dir, ["prune"], deps(merged()))).split("\n")).toEqual([
      "prune 4 merged trees (idle, nothing unpushed; one that holds what is nowhere else stays):",
      `  ${at("dirty")} · feat/dirty · in origin/main`,
      `  ${at("ff")} · feat/ff · in origin/main`,
      `  ${at("scratch")} · feat/scratch · in origin/main`,
      `  ${at("squashed")} · feat/squashed · #8 merged`,
    ]);
  });

  test("a commit that is missing here is never on main, and the others are still judged", async () => {
    const [main, ahead] = [repo.git("rev-parse", "origin/main"), repo.git("rev-parse", "feat/unpushed")];
    const merged = await headsOnMain(isolatedAsyncRunner, repo.dir, [main, main, ahead, "d".repeat(40), ""], main);
    expect([...merged]).toEqual([main]);
    expect((await headsOnMain(isolatedAsyncRunner, repo.dir, [main], "d".repeat(40))).size).toBe(0);
  });

  test("without gh only base ancestry counts, and it says so", async () => {
    const output = await treesCommand(repo.dir, ["prune"], { ...deps(""), asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh"], { code: 1, stderr: "gh: not logged in" }]]) });
    expect(output.split("\n")).toEqual([
      "prune 3 merged trees (idle, nothing unpushed; one that holds what is nowhere else stays):",
      `  ${at("dirty")} · feat/dirty · in origin/main`,
      `  ${at("ff")} · feat/ff · in origin/main`,
      `  ${at("scratch")} · feat/scratch · in origin/main`,
      "PR merges not checked (gh: not logged in); only trees already in base are listed.",
    ]);
  });

  test("unreadable sessions keep every tree, and it says why", async () => {
    const output = await treesCommand(repo.dir, ["prune"], { ...deps(merged()), claudeHome: join(repo.root, "no-claude-home") });
    expect(output.split("\n")).toEqual(["trees: nothing to prune", `Open sessions can't be read (no ${join(repo.root, "no-claude-home", "sessions")}), so every tree is kept.`]);
  });

  test.each(["--apply", "--auto"])("%s keeps the tree and branch when a newer plugin starts during the preview", async (mode) => {
    const baseline = deps(merged());
    using newer = newerPlugin();
    const asyncRunner: PlaceDeps["asyncRunner"] = { async run(argv, options) {
      const result = await baseline.asyncRunner.run(argv, options);
      if (argv.includes("--batch-check")) newer.start();
      return result;
    } };
    const args = mode === "--apply" ? ["prune", mode] : ["prune", mode, "--wait", "--spec", "ff"];
    const line = await treesCommand(repo.dir, args, { ...baseline, asyncRunner });
    expect(existsSync(at("ff"))).toBe(true);
    expect(repo.git("branch", "--list", "feat/ff")).toContain("feat/ff");
    expect(line).toContain("This session runs an older plugin");
  });

  test("a clean commit made after the worktree scan protects both the tree and branch", async () => {
    late.git("push", "-q", "-u", "origin", "feat/late");
    const baseline = deps(merged());
    const asyncRunner: PlaceDeps["asyncRunner"] = { async run(argv, options) {
      if (argv[0] === "gh") late.commitAll("unpushed after preview");
      return baseline.asyncRunner.run(argv, options);
    } };
    const result = await treesCommand(repo.dir, ["prune", "--apply"], { ...baseline, asyncRunner });
    expect(result).toContain("worktree changed");
    expect(late.git("rev-parse", "HEAD")).toBe(repo.git("rev-parse", "refs/heads/feat/late"));
  });

  test("--apply removes the trees and their branches, and names the edits in those that stay", async () => {
    const lines = (await treesCommand(repo.dir, ["prune", "--apply"], deps(merged()))).split("\n");
    expect(lines[0]).toBe(`kept ${at("dirty")}: it holds what is nowhere else: README.md`);
    expect(lines[1]).toBe(`removed ${at("ff")} and branch feat/ff`);
    expect(lines[2]).toBe(`kept ${at("scratch")}: it holds what is nowhere else: notes.md`);
    expect(lines[3]).toBe(`removed ${at("squashed")} and branch feat/squashed`);
    expect(["ff", "squashed"].map((name) => existsSync(at(name)))).toEqual([false, false]);
    expect(["unpushed", "dirty", "scratch", "fresh", "busy", "claimed"].map((name) => existsSync(at(name)))).toEqual([true, true, true, true, true, true]);
    expect(existsSync(join(elsewhere, "chat"))).toBe(true);
    expect(repo.git("branch", "--list", "feat/ff", "feat/squashed")).toBe("");
  });
});

describe("trees prune --auto --wait (the background run)", () => {
  let repo: TestRepo;
  let claude: Tree;
  let squashedHead: string, earlierHead: string;
  // What an earlier PR of ff shipped.
  const EARLIER = "crew/ff-" + "a".repeat(12);
  const runner = { run: (argv: readonly string[], options?: RunOptions) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
  const deps = (): PlaceDeps => ({
    runner,
    asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh", "pr", "list"], { stdout: JSON.stringify([{ number: 8, headRefName: "feat/squashed", headRefOid: squashedHead }, { number: 9, headRefName: EARLIER, headRefOid: earlierHead }]) }]]),
    claudeHome: claude.root,
    env: { CLAUDE_CODE_SESSION_ID: "me" },
    home: repo.root,
  });
  const at = (name: string) => join(realpathSync(repo.root), "trees", name);

  beforeAll(() => {
    repo = repoWithOrigin("spec-trees-prune-auto-");
    claude = createTree("spec-trees-prune-auto-claude-");
    recordTreeRoot(repo, join(realpathSync(repo.root), "trees"));
    repo.write("README.md", "tracked");
    repo.write("docs/specs/_playbook/settings.md", "---\nboard:\n  record: off\n---\n");
    for (const spec of ["ff", "dirty", "squashed", "fresh"]) {
      repo.write("docs/specs/" + spec + "/CLAUDE.md", "# Tool");
      for (const [file, text] of specFiles([{ id: "1", done: spec !== "fresh", tasks: [["Delivered", true]] }]))
        repo.write("docs/specs/" + spec + "/" + file, text);
    }
    repo.commitAll("a tracked file to edit");
    repo.git("push", "-q", "origin", "main");
    const ff = repo.addWorktree("trees/ff", "feat/ff");
    ff.write("ff.md", "x");
    ff.commitAll("fast-forwarded into main");
    ff.git("push", "-q", "origin", "HEAD:main");
    const squashed = repo.addWorktree("trees/squashed", "feat/squashed");
    squashed.write("s.md", "x");
    squashed.commitAll("squash-merged as #8");
    squashedHead = squashed.git("rev-parse", "HEAD");
    const earlier = repo.addWorktree("trees/earlier", EARLIER);
    earlier.write("e.md", "x");
    earlier.commitAll("squash-merged as #9");
    earlierHead = earlier.git("rev-parse", "HEAD");
    const unpushed = repo.addWorktree("trees/unpushed", "feat/unpushed");
    unpushed.write("u.md", "x");
    unpushed.commitAll("never pushed");
    const dirty = repo.addWorktree("trees/dirty", "feat/dirty");
    dirty.write("README.md", "edited, not committed");
    dirty.git("push", "-q", "-u", "origin", "feat/dirty");
    repo.addWorktree("trees/fresh", "feat/fresh").git("push", "-q", "-u", "origin", "feat/fresh");
    repo.addWorktree("trees/busy", "feat/busy");
    mkdirSync(join(repo.root, "trees", "leftover", "node_modules"), { recursive: true });
    claude.write(`sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: "other", cwd: at("busy"), procStart: "start", status: "idle", name: "x execute 1", updatedAt: Date.now() }));
  });
  afterAll(() => {
    repo.cleanup();
    claude.cleanup();
  });

  test("the list names folders git doesn't know as worktrees, apart from the trees", async () => {
    const lines = (await treesCommand(repo.dir, ["prune"], deps())).split("\n");
    expect(lines.slice(-2)).toEqual(["1 folder is not a registered worktree, left alone:", `  ${at("leftover")}`]);
  });

  test("removes merged, pushed, idle trees without asking and says so in one line; keeps everything else", async () => {
    const prune = (spec: string) => treesCommand(repo.dir, ["prune", "--auto", "--wait", "--spec", spec], deps());
    expect(await prune("ff")).toContain("Pruned 2 merged trees (earlier, ff)");
    expect(existsSync(at("squashed"))).toBeTrue();
    expect(await prune("fresh")).toContain("Pruned 0");
    // A session that starts there has no claim yet.
    expect(keepFolder(at("squashed"))).toBeUndefined();
    expect(await prune("squashed")).toContain("Pruned 0 merged trees · kept 1, somebody was just given it (squashed)");
    freeFolders();
    expect(await treesCommand(repo.dir, ["prune", "--auto", "--wait"], deps())).toContain("Pruned 1 merged tree (squashed) · 1 folder not a worktree");
    expect(["ff", "squashed"].map((name) => existsSync(at(name)))).toEqual([false, false]);
    expect(["unpushed", "dirty", "fresh", "busy", "leftover"].map((name) => existsSync(at(name)))).toEqual([true, true, true, true, true]);
    expect(repo.git("branch", "--list", "feat/ff", "feat/squashed")).toBe("");
    // Repeat against the same post-prune state, even when this case runs alone.
    expect(await prune("ff")).toContain("Pruned 0");
  });

  test("unreadable sessions remove nothing, and the line says why", async () => {
    const output = await treesCommand(repo.dir, ["prune", "--auto", "--wait", "--spec", "ff"], { ...deps(), claudeHome: join(repo.root, "no-claude-home") });
    expect(output).toBe(`Pruned 0 merged trees · 1 folder not a worktree, left alone (leftover) · open sessions unreadable (no ${join(repo.root, "no-claude-home", "sessions")}), every tree kept`);
  });

  describe("the folder of a finished setup or check", () => {
    const ids = ["2", "3", "4", "5"];
    let main: WorkingCopy, laned: WorkingCopy;
    const folders = new Map<string, WorkingCopy>();
    beforeAll(() => {
      main = repo.addWorktree("plan", "plan");
      main.git("reset", "-q", "--hard", "origin/main");
      const phases = ids.map((id) => ({ id, done: id !== "5", edges: "work: setup\ncode: false", tasks: [[`Seen ${id}`, true] as [string, true]] }));
      for (const [file, text] of specFiles([{ id: "1", done: true, tasks: [["Delivered", true]] }, ...phases])) main.write("docs/specs/ff/" + file, text);
      publish("setup phases");
      for (const id of ids) folders.set(id, repo.addWorktree("trees/ff-work-" + id, "work/ff/" + id));
      laned = repo.addWorktree("trees/laned-work-7", "work/laned/7");
    });
    const publish = (message: string) => { main.commitAll(message); main.git("push", "-q", "origin", "HEAD:refs/heads/main"); };
    const commit = (tree: WorkingCopy, file: string) => { tree.write(file, "seen"); tree.commitAll(file); return tree.git("rev-parse", "HEAD"); };

    test("it goes with its spec's others, unless something of it is nowhere else", async () => {
      const work = (id: string, file: string) => {
        const tree = folders.get(id)!;
        tree.git("reset", "-q", "--hard", "origin/main");
        commit(tree, file);
        tree.git("push", "-q", "origin", "work/ff/" + id);
        return tree;
      };
      work("2", "docs/specs/ff/research/two.md");
      work("3", "scripts/seed.ts");
      work("5", "scripts/open.ts");
      // Somebody else deleted it on origin, and this clone doesn't know.
      const gone = work("4", "scripts/other.ts");
      gone.git("push", "-q", "origin", ":work/ff/4");
      gone.git("update-ref", "refs/remotes/origin/work/ff/4", "HEAD");
      const prune = () => treesCommand(repo.dir, ["prune", "--auto", "--wait", "--spec", "ff"], deps());
      const left = () => ids.filter((id) => existsSync(at("ff-work-" + id)));

      expect(await prune()).toContain("ff-work-3");
      expect(left()).toEqual(["2", "4", "5"]);
      main.write("docs/specs/ff/research/two.md", "seen");
      publish("documents of 2");
      await prune();
      expect(left()).toEqual(["4", "5"]);
    });

    test("documents of other lanes never keep one that was cut from the shared branch, its own do", () => {
      const branch = "work/laned/7";
      const facts = (published: Record<string, string>, mergedShared: string[] = []) => ownTreeFacts(gitAt(repo.dir, runner), { branch, head: laned.git("rev-parse", "HEAD") },
        { main: repo.git("rev-parse", "origin/main"), shared: "feat/laned", mergedShared, tipOf: (name) => published[name] });
      const lanes = commit(laned, "docs/specs/laned/lane.md");
      laned.git("push", "-q", "origin", "HEAD:refs/heads/feat/laned");
      expect(facts({ "feat/laned": lanes })).toEqual({ isOnOrigin: true, hasUnpublishedDocs: false });
      // Released and deleted before the cleanup looked.
      expect(facts({}, [lanes])).toEqual({ isOnOrigin: true, hasUnpublishedDocs: false });
      expect(facts({}).isOnOrigin).toBeFalse();
      const script = commit(laned, "scripts/seed.ts");
      expect(facts({ "feat/laned": lanes }, [lanes]).isOnOrigin).toBeFalse();
      // Origin deleted the shared branch after its release. This clone still knows what it had.
      expect(facts({ [branch]: script })).toEqual({ isOnOrigin: true, hasUnpublishedDocs: false });
      expect(facts({ [branch]: commit(laned, "docs/specs/laned/seen.md") })).toEqual({ isOnOrigin: true, hasUnpublishedDocs: true });
    });
  });

  describe("a completed lane", () => {
    const branch = "feat/complete-pr-a";
    let tree: WorkingCopy;
    beforeAll(() => { tree = repo.addWorktree("trees/complete", branch); });

    test("an unpublished document and a merge resolution both keep it", () => {
      const git = gitAt(repo.dir, runner);
      const lane = { spec: "complete", specBranch: "feat/complete", laneOpen: false };
      const published = (destination: string) => laneTreeFacts(git, { branch, head: tree.git("rev-parse", "HEAD") }, lane, destination).published;
      const push = () => {
        tree.git("push", "-q", "-u", "origin", branch, "HEAD:feat/complete");
        return tree.git("rev-parse", "refs/remotes/origin/feat/complete");
      };
      const base = push();
      tree.write("docs/specs/complete/research.md", "local only");
      tree.commitAll("unpublished notes");
      expect(published(base)).toBeFalse();
      const notes = push();
      expect(published(notes)).toBeTrue();
      tree.git("merge", "--no-commit", "--no-ff", "origin/main");
      tree.write("resolution.js", "extra code");
      tree.commitAll("extra resolution in a local merge");
      expect(tree.git("rev-list", "--parents", "-n", "1", "HEAD").split(" ")).toHaveLength(3);
      expect(published(notes)).toBeFalse();
      expect(published(push())).toBeTrue();
    });
  });
});
