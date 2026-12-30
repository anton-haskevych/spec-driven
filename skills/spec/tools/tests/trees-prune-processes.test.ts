import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner, RunResult } from "../core/run";
import { specFiles } from "./join-fixtures";
import { treesCommand } from "../commands/trees";
import { liveSession } from "./factories";
import { fetchMain } from "./pin-default";
import { asyncStubRunner, emptyFolder, gitStub } from "./stub-runner";
import { withCommits } from "./committed-tree";
import { createTree, type Tree } from "./tree";

const branch = "feat/parked";
const head = "a".repeat(40);
const deletion = ["git", "update-ref", "--no-deref", "-d", "refs/heads/" + branch, head];
const removal = (path: string) => ["git", "-c", "status.showUntrackedFiles=normal", "worktree", "remove", path];
const procStart = "Thu Oct  1 22:53:33 2026";
const older = liveSession({ pid: 20_000_001, parkedJobId: "parked", procStart });
const newer = liveSession({ pid: 20_000_002, updatedAt: new Date(older.updatedAt.getTime() + 1), procStart });
const listed = (pids: number[]): RunResult => ({ code: 0, stdout: pids.map((pid) => `${pid} ${procStart}\n`).join(""), stderr: "" });
// How the check of a folder lists programs. The other calls of ps are about sessions.
const PROGRAMS = "-axww";
const failed: RunResult = { code: 2, stdout: "", stderr: "failed to inspect processes" };

describe("prune checks every process of a resumed Claude session", () => {
  let home: Tree;
  let target: string;
  let git: ReturnType<typeof gitStub>;
  let published: ReturnType<typeof withCommits>;

  beforeEach(() => {
    home = createTree();
    const root = realpathSync(home.root);
    target = join(root, "parked");
    mkdirSync(target);
    mkdirSync(join(root, "main"));
    home.write("spec-driven/local.md", `---\nworktrees:\n  root: ${JSON.stringify(root)}\n---\n`);
    home.write(`sessions/${newer.pid}.json`, JSON.stringify({ ...newer, cwd: join(root, "main") }));
    published = withCommits({ run: (argv, options) => git.run(argv, options) });
    published.write(head, "docs/specs/_playbook/settings.md", "---\nboard:\n  record: off\n---\n");
    published.write(head, "docs/specs/parked/CLAUDE.md", "# Parked");
    for (const [file, text] of specFiles([{ id: "1", done: true, tasks: [["Delivered", true]] }]))
      published.write(head, "docs/specs/parked/" + file, text);
    const trees = [`worktree ${root}/main`, "HEAD " + head, "branch refs/heads/main", "",
      `worktree ${target}`, "HEAD " + head, "branch refs/heads/" + branch, "", ""];
    const list = ["git", "--no-optional-locks", "worktree", "list", "--porcelain"];
    git = gitStub({ commonDir: root, answers: [
      [list, { stdout: trees.join("\n") }],
      [[...list, "-z"], { stdout: trees.join("\0") }],
      ...emptyFolder(target, join(root, "main")),
      ...fetchMain(head),
      [["git", "log", "-1", "--format=%cI", head], { stdout: "2026-11-01T00:00:00Z" }],
      [["git", "rev-parse", "--show-prefix"], { stdout: "" }],
      [["git", "for-each-ref", "--format=%(refname:short)%09%(upstream:short)", "refs/heads/"], { stdout: `${branch}\torigin/${branch}` }],
      [removal(target), {}],
      [["git", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(worktreepath)%09%(symref)", "refs/heads/" + branch],
        { stdout: `refs/heads/${branch}\t${head}\t\t\n` }],
      [deletion, {}],
    ] });
  });
  afterEach(() => home.cleanup());

  function park() {
    home.write(`sessions/${older.pid}.json`, JSON.stringify({ ...older, cwd: target }));
  }

  function prune(args: string[], ps: (call: number) => RunResult, caller = "other") {
    let calls = 0;
    const runner: Runner = { run: (argv, options) => argv[0] === "ps" && argv[1] !== PROGRAMS ? ps(++calls) : published.runner.run(argv, options) };
    return treesCommand(join(home.root, "main"), ["prune", ...args], {
      runner, asyncRunner: asyncStubRunner([[["gh", "pr", "list"], { stdout: "[]" }], [["git", "--no-replace-objects", "cat-file", "--batch-check"], { stdout: `${head} commit 200\n` }], [["git", "--no-replace-objects", "rev-list"], {}]]),
      home: home.root, claudeHome: home.root, env: { CLAUDE_CODE_SESSION_ID: caller },
    });
  }

  function effects() {
    return git.calls.filter((argv) => argv[0] === "git" && (argv.includes("remove") || argv.includes("-d")));
  }

  test("a verified idle tree reaches both effects", async () => {
    await prune(["--apply"], () => listed([newer.pid]));
    expect(effects()).toEqual([removal(target), deletion]);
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
    const output = await prune(["--auto", "--wait", "--spec", "parked"], (call) => call === at ? failed : listed([newer.pid]));
    expect(effects()).toEqual([]);
    expect(output).toContain("Pruned 0");
    expect(output).toContain("sessions");
  });

  test("failure only at the final branch check preserves the ref", async () => {
    const output = await prune(["--apply"], (call) => call === 3 ? failed : listed([newer.pid]));
    expect(effects()).toEqual([removal(target)]);
    expect(output).toContain(`branch ${branch} kept`);
  });
});
