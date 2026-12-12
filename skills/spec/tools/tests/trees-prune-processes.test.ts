import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner, RunResult } from "../core/run";
import { treesCommand } from "../commands/trees";
import { liveSession } from "./factories";
import { asyncStubRunner, gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const branch = "feat/parked";
const procStart = "Thu Oct  1 22:53:33 2026";
const older = liveSession({ pid: 20_000_001, parkedJobId: "parked", procStart });
const newer = liveSession({ pid: 20_000_002, updatedAt: new Date(older.updatedAt.getTime() + 1), procStart });
const listed = (pids: number[]): RunResult => ({ code: 0, stdout: pids.map((pid) => `${pid} ${procStart}\n`).join(""), stderr: "" });
const failed: RunResult = { code: 2, stdout: "", stderr: "failed to inspect processes" };

describe("prune checks every process of a resumed Claude session", () => {
  let home: Tree;
  let target: string;
  let git: ReturnType<typeof gitStub>;

  beforeEach(() => {
    home = createTree();
    const root = realpathSync(home.root);
    target = join(root, "parked");
    mkdirSync(target);
    home.write("spec-driven/local.md", `---\nworktrees:\n  root: ${JSON.stringify(root)}\n---\n`);
    home.write(`sessions/${newer.pid}.json`, JSON.stringify({ ...newer, cwd: join(root, "main") }));
    const head = "a".repeat(40);
    const trees = [`worktree ${root}/main`, "HEAD " + head, "branch refs/heads/main", "",
      `worktree ${target}`, "HEAD " + head, "branch refs/heads/" + branch, "", ""];
    const list = ["git", "--no-optional-locks", "worktree", "list", "--porcelain"];
    git = gitStub({ commonDir: root, answers: [
      [list, { stdout: trees.join("\n") }],
      [[...list, "-z"], { stdout: trees.join("\0") }],
      [["git", "-C", target, "--no-optional-locks", "ls-files", "--cached", "-v", "-z"], { stdout: "H tracked\0" }],
      [["git", "fetch", "-q", "origin", "main"], {}],
      [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { stdout: head }],
      [["git", "log", "-1", "--format=%cI", head], { code: 1 }],
      [["git", "for-each-ref", "--format=%(refname:short)%09%(upstream:short)", "refs/heads/"], { stdout: `${branch}\torigin/${branch}` }],
      [["git", "worktree", "remove", target], {}],
      [["git", "rev-parse", "--verify", "refs/heads/" + branch], { stdout: head }],
      [["git", "branch", "-D", "--", branch], {}],
    ] });
  });
  afterEach(() => home.cleanup());

  function park() {
    home.write(`sessions/${older.pid}.json`, JSON.stringify({ ...older, cwd: target }));
  }

  function prune(args: string[], ps: (call: number) => RunResult, caller = "other") {
    let calls = 0;
    const runner: Runner = { run: (argv, options) => argv[0] === "ps" ? ps(++calls) : git.run(argv, options) };
    return treesCommand(join(home.root, "main"), ["prune", ...args], {
      runner, asyncRunner: asyncStubRunner([[["gh", "pr", "list"], { stdout: "[]" }], [["git", "merge-base"], {}]]),
      home: home.root, claudeHome: home.root, env: { CLAUDE_CODE_SESSION_ID: caller },
    });
  }

  function effects() {
    return git.calls.filter((argv) => argv[2] === "remove" || argv.includes("-D"));
  }

  test("a verified idle tree reaches both effects", async () => {
    await prune(["--apply"], () => listed([newer.pid]));
    expect(effects()).toEqual([["git", "worktree", "remove", target], ["git", "branch", "-D", "--", branch]]);
  });

  test("preview keeps an older parked process even with the caller's session ID", async () => {
    park();
    expect(await prune([], () => listed([older.pid, newer.pid]), newer.sessionId)).toBe("trees: nothing to prune");
  });

  test("a parked process that appears after preview protects both checkout and branch", async () => {
    const output = await prune(["--apply"], (call) => {
      if (call > 1) return listed([older.pid, newer.pid]);
      park();
      return listed([newer.pid]);
    });
    expect(effects()).toEqual([]);
    expect(output).toContain("open there");
  });

  test.each([1, 2])("automatic cleanup retains the checkout and branch if ps fails on call %i", async (at) => {
    const output = await prune(["--auto", "--wait"], (call) => call === at ? failed : listed([newer.pid]));
    expect(effects()).toEqual([]);
    expect(output).toContain("Pruned 0");
    expect(output).toContain("sessions");
  });

  test("failure only at the final branch check preserves the ref", async () => {
    const output = await prune(["--apply"], (call) => call === 3 ? failed : listed([newer.pid]));
    expect(effects()).toEqual([["git", "worktree", "remove", target]]);
    expect(output).toContain(`branch ${branch} kept`);
  });
});
