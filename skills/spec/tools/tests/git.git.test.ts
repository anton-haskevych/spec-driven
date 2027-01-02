import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { authorName, checkoutPaths, gitAt, gitCommonDir, gitFailureReason, runnerName, stateDir, stateDirIn } from "../core/git";
import { networkGit } from "../core/remote-git";
import { commonDirOnDisk, gitExecutable } from "../core/git-process";
import { systemRunner } from "../core/run";
import { answersInHub } from "../plan/git-answer-store";
import { answerBook } from "../plan/git-answers";
import { hubFolder } from "./hub-fixture";
import { anonymousRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { stubRunner } from "./stub-runner";

const ASK = ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"];
const real = (cwd: string) => Bun.spawnSync(ASK, { cwd }).stdout.toString();

describe("gitAt", () => {
  test("runs git in the directory and returns trimmed stdout", () => {
    const runner = stubRunner([[["git", "rev-parse", "HEAD"], { stdout: "abc123\n" }]]);
    expect(gitAt("/repo", runner).out(["rev-parse", "HEAD"])).toEqual({ ok: true, value: "abc123" });
    expect(runner.calls).toEqual([["git", "rev-parse", "HEAD"]]);
  });

  test("a failure names the git sub-command and git's reason", () => {
    const runner = stubRunner([[["git", "push"], { code: 1, stderr: "fatal: no remote\nhint: add one\n" }]]);
    expect(networkGit(gitAt("/repo", runner)).out(["push", "origin"], {})).toEqual({ ok: false, reason: "git push failed: fatal: no remote" });
  });
});

describe("gitFailureReason", () => {
  test("a rejected push gives the rejection line, not the 'To <remote>' line git prints first", () => {
    const stderr = [
      "To https://github.com/anton-haskevych/spec-driven.git",
      " ! [rejected]        feat/x -> feat/x (non-fast-forward)",
      "error: failed to push some refs to 'https://github.com/anton-haskevych/spec-driven.git'",
      "hint: Updates were rejected because the tip of your current branch is behind",
    ].join("\n");
    expect(gitFailureReason(stderr)).toBe("! [rejected]        feat/x -> feat/x (non-fast-forward)");
  });

  test("otherwise the first fatal or error line, past progress chatter", () => {
    expect(gitFailureReason("remote: Enumerating objects: 5\nerror: src refspec main does not match any\n")).toBe("error: src refspec main does not match any");
  });

  test("a real rejected push says why", () => {
    const repo = repoWithOrigin("spec-git-rejected-");
    try {
      const other = repo.clone("other");
      other.write("theirs.md", "x");
      other.commitAll("theirs");
      other.git("push", "-q", "origin", "main");
      repo.write("ours.md", "y");
      repo.commitAll("ours");
      const pushed = networkGit(gitAt(repo.dir, isolatedRunner)).out(["push", "origin", "main"], {});
      expect(pushed.ok).toBe(false);
      expect(!pushed.ok && pushed.reason).toMatch(/^git push failed: ! \[rejected\]\s+main -> main \(fetch first\)$/);
    } finally {
      repo.cleanup();
    }
  });

  test("with no marked line, the first line; nothing at all is empty", () => {
    expect(gitFailureReason("something odd\nmore\n")).toBe("something odd");
    expect(gitFailureReason("")).toBe("");
  });
});

describe("authorName", () => {
  test("is the name part of git's author identity", () => {
    const repo = repoWithOrigin("spec-git-author-");
    try {
      expect(authorName(gitAt(repo.dir, isolatedRunner))).toBe("spec-tests");
    } finally {
      repo.cleanup();
    }
  });

  test("is undefined when git can't say", () => {
    expect(authorName(gitAt("/repo", stubRunner([[["git", "var"], { code: 128, stderr: "fatal: no name" }]])))).toBeUndefined();  });
});

describe("runnerName", () => {
  const RUNNER_IDENT = ["git", "-c", "user.useConfigOnly=true", "-c", "user.email=spec-driven@invalid", "var", "GIT_AUTHOR_IDENT"];
  const NOT_SET = { ok: false, reason: "can't tell who you are; set git user.name" } as const;

  test("is the configured name, with a placeholder email so a name-only config works", () => {
    const runner = stubRunner([[RUNNER_IDENT, { stdout: "Taras K <spec-driven@invalid> 1792296445 -0700\n" }]]);
    expect(runnerName(gitAt("/repo", runner))).toEqual({ ok: true, value: "Taras K" });
  });

  test("refuses when git has no configured name, instead of guessing one from the OS account", () => {
    const repo = repoWithOrigin("spec-git-runner-none-");
    try {
      expect(runnerName(gitAt(repo.dir, anonymousRunner))).toEqual(NOT_SET);
    } finally {
      repo.cleanup();
    }
  });

  test("reads a repo-local user.name with no email set", () => {
    const repo = repoWithOrigin("spec-git-runner-local-");
    try {
      repo.git("config", "user.name", "Taras Korpach");
      expect(runnerName(gitAt(repo.dir, anonymousRunner))).toEqual({ ok: true, value: "Taras Korpach" });
    } finally {
      repo.cleanup();
    }
  });

  test("refuses a name with under 3 letters to match on, such as a Cyrillic one", () => {
    const repo = repoWithOrigin("spec-git-runner-cyrillic-");
    try {
      repo.git("config", "user.name", "Тарас");
      expect(runnerName(gitAt(repo.dir, anonymousRunner))).toEqual({ ok: false, reason: "git user.name Тарас is too short to match anyone; use at least 3 letters" });
    } finally {
      repo.cleanup();
    }
  });
});

describe("gitCommonDir", () => {
  test("is shared by the main checkout and its linked worktrees", () => {
    const repo = repoWithOrigin("spec-git-common-");
    try {
      const tree = repo.addWorktree("tree", "feat/tree");
      const expected = realpathSync(join(repo.dir, ".git"));
      expect(gitCommonDir(gitAt(repo.dir, isolatedRunner))).toEqual({ ok: true, value: expected });
      expect(gitCommonDir(gitAt(tree.dir, isolatedRunner))).toEqual({ ok: true, value: expected });
      expect(checkoutPaths(gitAt(tree.dir, isolatedRunner))).toEqual({ top: realpathSync(tree.dir), common: expected });
    } finally {
      repo.cleanup();
    }
  });
});

describe("stateDir", () => {
  test("is one folder of the common dir, so every worktree of a clone shares it", () => {
    const repo = repoWithOrigin("spec-git-state-");
    try {
      const tree = repo.addWorktree("tree", "feat/tree");
      const expected = join(realpathSync(join(repo.dir, ".git")), "spec-board", "babysit");
      expect(stateDir(gitAt(repo.dir, isolatedRunner), "babysit")).toEqual({ ok: true, value: expected });
      expect(stateDir(gitAt(tree.dir, isolatedRunner), "babysit")).toEqual({ ok: true, value: expected });
    } finally {
      repo.cleanup();
    }
  });

  test("passes git's failure through", () => {
    const git = gitAt("/nowhere", stubRunner([[["git", "rev-parse"], { code: 128, stderr: "fatal: not a git repository" }]]));
    expect(stateDir(git, "claims")).toEqual({ ok: false, reason: "git rev-parse failed: fatal: not a git repository" });
  });

  test("stateDirIn joins segments under spec-board", () => {
    expect(stateDirIn("/repo/.git", "base", "abc")).toBe("/repo/.git/spec-board/base/abc");
  });
});

describe("the shared Git folder read from disk", () => {
  let repo: TestRepo;
  beforeAll(() => { repo = repoWithOrigin("git-process-"); });
  afterAll(() => repo.cleanup());

  test("matches git from the root, a subfolder, a linked worktree and a symlink", () => {
    repo.write("docs/a.md", "a\n");
    repo.commitAll("docs");
    const linked = repo.addWorktree("linked", "feat/linked");
    const alias = join(repo.root, "alias");
    symlinkSync(linked.dir, alias);
    for (const cwd of [repo.dir, join(repo.dir, "docs"), linked.dir, join(linked.dir, "docs"), alias]) {
      const known = commonDirOnDisk(ASK, { cwd });
      expect(known?.stdout).toBe(real(cwd));
      expect(systemRunner.run(ASK, { cwd }).stdout).toBe(real(cwd));
    }
  });

  test("leaves bare, broken and redirected repositories to git", () => {
    const broken = join(repo.root, "broken");
    mkdirSync(join(broken, ".git"), { recursive: true });
    expect(commonDirOnDisk(ASK, { cwd: repo.origin })).toBeUndefined();
    expect(commonDirOnDisk(ASK, { cwd: broken })).toBeUndefined();
    expect(commonDirOnDisk(ASK, { cwd: repo.dir, env: { GIT_DIR: repo.origin } })).toBeUndefined();
  });

  test("sees a removed repository on the next call", () => {
    const copy = repo.clone("copy");
    expect(commonDirOnDisk(ASK, { cwd: copy.dir })?.code).toBe(0);
    rmSync(join(copy.dir, ".git"), { recursive: true });
    expect(commonDirOnDisk(ASK, { cwd: copy.dir })).toBeUndefined();
  });

  test.skipIf(process.platform !== "darwin")("the git behind Apple's wrapper is started directly, also when nobody chose an Xcode", () => {
    const env = { PATH: "/usr/bin:/bin", DEVELOPER_DIR: undefined, TOOLCHAINS: undefined };
    const behind = Bun.spawnSync(["/usr/bin/xcrun", "-f", "git"], { env: { PATH: env.PATH } }).stdout.toString().trim();
    expect(gitExecutable(ASK, { env })).toEqual([behind, ...ASK.slice(1)]);
  });

  test("a git placed earlier on PATH is still the one that runs", () => {
    const bin = join(repo.root, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "git"), "#!/bin/sh\necho stand-in\n");
    chmodSync(join(bin, "git"), 0o755);
    const env = { PATH: bin + ":" + process.env.PATH };
    expect(gitExecutable(ASK, { env })).toEqual(ASK);
    expect(systemRunner.run(ASK, { cwd: repo.dir, env }).stdout).toBe("stand-in\n");
  });
});

// tests/fake-history.ts says the same of a clone that is cut off.
test("a cut clone is wrong about history and added paths, and nothing of that is kept for a whole one", () => {
  using folder = hubFolder();
  const repo = repoWithOrigin("git-answers-"), dir = join(repo.root, "cut");
  try {
    const commit = (path: string) => { repo.write(path, path); repo.commitAll(path); return repo.git("rev-parse", "HEAD"); };
    const old = commit("src/old.ts"), base = commit("src/base.ts"), notes = commit("docs/specs/x/notes.md"), tip = commit("src/new.ts");
    repo.git("push", "-q", "origin", "HEAD:main");
    // One branch has everything, and `old` comes in with a name of its own.
    repo.git("push", "-q", "origin", `${old}:refs/heads/old`);
    repo.git("clone", "-q", "--depth", "2", "--no-single-branch", `file://${repo.origin}`, dir);
    const store = answersInHub(folder.open(), "p");
    const all = (cwd: string) => {
      const asking = (rev: string) => answerBook(gitAt(cwd, isolatedRunner), { name: "main", rev }, () => "not needed", store).asking();
      const answers = asking(tip), fromOld = asking(old);
      return { isIn: answers.isIn(old, tip), isBaseIn: answers.isIn(base, tip), added: fromOld.addedPaths(notes, old), changed: answers.changedPaths(tip) };
    };
    expect(all(dir)).toEqual({ isIn: "no", isBaseIn: "unknown", added: expect.arrayContaining(["src/old.ts"]), changed: ["src/new.ts"] });
    expect(all(repo.dir)).toEqual({ isIn: "yes", isBaseIn: "yes", added: ["docs/specs/x/notes.md", "src/base.ts"], changed: ["src/new.ts"] });
    expect(answerBook(gitAt(dir, isolatedRunner), { name: "main", rev: tip }, () => "not needed", store).asking().isIn(old, tip)).toBe("yes");
  } finally { repo.cleanup(); }
});
