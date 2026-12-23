import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { treesCommand } from "../commands/trees";
import type { RunOptions } from "../core/run";
import { placeTree, type PlaceDeps } from "../trees/place";
import { placeDepsFor } from "../trees/place-system";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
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
    repo.write("docs/specs/a/progress.md", ["1 — One", "2 — Two", "3 — Three"].map((title, index) => `- [ ] Phase ${title} → \`phases/phase-${index + 1}.md\``).join("\n") + "\n");
    repo.write("docs/specs/a/phases/phase-1.md", phase("A"));
    repo.write("docs/specs/a/phases/phase-2.md", phase("A"));
    repo.write("docs/specs/a/phases/phase-3.md", phase("B"));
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

  test("a writer floor arriving during fetch prevents checkout creation", async () => {
    const marker = ".git/spec-board/writer-floor.json";
    const late: PlaceDeps["asyncRunner"] = { async run(argv, options) {
      const result = await isolatedAsyncRunner.run(argv, options);
      if (argv[1] === "fetch" && result.code === 0) repo.write(marker, "{}");
      return result;
    } };
    try {
      const output = await treesCommand(repo.dir, ["place", "a", "3"], { ...deps(), asyncRunner: late });
      expect(existsSync(join(repo.dir, marker))).toBeTrue();
      expect(output).toContain("writer protection");
      expect(repo.git("branch", "--list", "feat/a-pr-b")).toBe("");
      expect(existsSync(join(home, "claude-worktrees", "work", "a-pr-b"))).toBeFalse();
    } finally { rmSync(join(repo.dir, marker), { force: true }); }
  });

  test("--json carries the placement; unknown phases are refused", async () => {
    const parsed = JSON.parse(await treesCommand(repo.dir, ["place", "a", "3", "--json"], deps()));
    expect(parsed.placement).toMatchObject({ kind: "added", branch: "feat/a-pr-b", how: "created", path: join(home, "claude-worktrees", "work", "a-pr-b") });
    expect(await treesCommand(repo.dir, ["place", "a", "9"], deps())).toBe("trees: phase 9 is not in a");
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
});
