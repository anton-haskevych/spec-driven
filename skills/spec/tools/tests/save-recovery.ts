import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { publishDocsReport } from "../commands/publish-docs";
import { resolveDocsReport } from "../commands/resolve-docs";
import { pushReport } from "../commands/push";
import type { Runner } from "../core/run";
import { withCaller } from "../runtime/caller-context";
import { LOCAL_CODEX } from "../runtime/sessions";
import type { TestRepo } from "./git-repo";

const path = "docs/specs/a/progress.md";
const timeout = { code: 124, stdout: "", stderr: "timed out after 10000 ms" };
const author = (id: string, save: () => string) => withCaller({ own: { source: LOCAL_CODEX, id },
  revision: "test", sessions: [], planPaths: ["docs/specs/a/"] }, save);

function hook(repo: TestRepo) {
  const file = join(repo.root, "hooks.log");
  writeFileSync(join(repo.dir, ".git/hooks/pre-push"), '#!/bin/sh\necho sent >>"' + file + '"\n', { mode: 0o755 });
  return () => readFileSync(file, "utf8").trim().split("\n").length;
}

export function saveRecovery(get: () => TestRepo, isolatedRunner: Runner) {
  featureChecks(get, isolatedRunner);
  resolutionChecks(get, isolatedRunner);
  branchChecks(get, isolatedRunner);
}

function featureChecks(get: () => TestRepo, isolatedRunner: Runner) {
  test("feature recovery holds the final push until local merge succeeds", () => {
    const repo = get();
    const hooks = hook(repo);
    repo.write(path, "new");
    repo.commitAll("new");
    const source = repo.git("rev-parse", "HEAD");
    const sends: string[] = [];
    let fail = true;
    const runner: Runner = { run(argv, options) {
      if (argv[1] === "merge" && fail) return timeout;
      const result = isolatedRunner.run(argv, options);
      if (argv[1] !== "push") return result;
      sends.push(argv.at(-1)!.split(":")[1]!);
      return result.code ? result : timeout;
    } };
    const save = () => publishDocsReport(repo.dir, ["a"], runner);
    expect(save()).toContain("snapshot merge failed");
    expect(sends).toEqual(["refs/heads/feat", "refs/heads/main"]);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "feat")).toBe(source);
    const main = repo.git("--git-dir", repo.origin, "rev-parse", "main");
    expect(repo.git("--git-dir", repo.origin, "show", "main:" + path)).toBe("new");
    fail = false;
    expect(save()).toContain("docs → main");
    expect(sends).toEqual(["refs/heads/feat", "refs/heads/main", "refs/heads/feat"]);
    expect(hooks()).toBe(3);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "feat^2")).toBe(repo.git("rev-parse", main + "^2"));
  });

  test("a prior sibling and a newer local commit cannot ride an author's snapshot", () => {
    const repo = get();
    const sibling = "docs/specs/b/design.md";
    repo.write(sibling, "private");
    repo.commitAll("sibling");
    repo.git("push", "origin", "feat");
    repo.write(path, "mine");
    repo.commitAll("mine");
    const source = repo.git("rev-parse", "HEAD");
    let sends = 0, offline = false;
    const runner: Runner = { run(argv, options) {
      if (offline && argv[1] === "ls-remote") return timeout;
      const result = isolatedRunner.run(argv, options);
      if (argv[1] !== "push") return result;
      sends++;
      offline = true;
      return timeout;
    } };
    const save = () => publishDocsReport(repo.dir, ["a"], runner);
    expect(author("owner", save)).toContain("unconfirmed");
    repo.write(path, "later");
    repo.commitAll("later");
    offline = false;
    expect(author("peer", save)).toContain("ownership changed");
    expect(author("owner", save)).toContain("unrelated work");
    expect(sends).toBe(1);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "feat")).toBe(source);
    expect(repo.git("--git-dir", repo.origin, "ls-tree", "main", sibling)).toBe("");
    expect(repo.git("show", "HEAD:" + path)).toBe("later");
  });
}

function manualResolution(repo: TestRepo, tree: string, resolve: (...args: string[]) => string, sends: string[]) {
  writeFileSync(join(tree, path), "resolved");
  repo.git("-C", tree, "commit", "-am", "resolve");
  const good = repo.git("-C", tree, "rev-parse", "HEAD");
  const bad = repo.git("commit-tree", good + "^{tree}", "-p", good + "^2", "-m", "missing peer");
  repo.git("-C", tree, "reset", "--soft", bad);
  expect(resolve("--push")).toContain("lost the original tip");
  expect(sends).toEqual([]);
  repo.git("-C", tree, "reset", "--soft", good);
}

function resolutionChecks(get: () => TestRepo, isolatedRunner: Runner) {
  test.each([false, true])("lost resolution and catch-up replies, manual %s", manual => {
    const repo = get();
    if (manual) {
      repo.git("switch", "main");
      repo.write(path, "peer");
      repo.commitAll("peer");
      repo.git("push", "origin", "main");
      repo.git("switch", "feat");
    }
    repo.write(path, "mine");
    repo.commitAll("mine");
    const sends: string[] = [];
    let offline = false, failRead = false;
    const runner: Runner = { run(argv, options) {
      if (failRead && argv.includes("ls-tree")) return timeout;
      if (argv[1] === "ls-remote" && offline) return timeout;
      const result = isolatedRunner.run(argv, options);
      if (argv[1] !== "push" || result.code) return result;
      expect(argv).toContain("--no-verify");
      sends.push(argv.at(-1)!.split(":")[1]!);
      offline = true;
      return timeout;
    } };
    const resolve = (...args: string[]) => resolveDocsReport(repo.dir, ["a", ...args],
      { runner, home: repo.root, now: new Date(), env: { CLAUDE_CODE_SESSION_ID: "s1" } });
    let first = resolve();
    const tree = repo.git("worktree", "list", "--porcelain").split("\n").find(x => x.endsWith(".resolve-docs-s1"))!.slice(9);
    if (manual) {
      expect(first).toContain("conflicts");
      manualResolution(repo, tree, resolve, sends);
      first = resolve("--push");
    }
    expect(first).toContain("unconfirmed");
    expect(first).not.toContain("--push again");
    expect(existsSync(tree)).toBeTrue();
    const retry = () => { offline = false; return manual ? resolve("--push") : resolve(); };
    if (manual) {
      failRead = true;
      expect(retry()).toContain("cannot verify resolved files");
      expect(sends).toEqual(["refs/heads/main"]);
      failRead = false;
    }
    expect(retry()).toContain("unconfirmed");
    expect(existsSync(tree)).toBeTrue();
    expect(retry()).toContain("caught up");
    expect(existsSync(tree)).toBeFalse();
    expect(sends).toEqual(["refs/heads/main", "refs/heads/feat"]);
    for (const branch of ["main", "feat"])
      expect(repo.git("--git-dir", repo.origin, "show", branch + ":" + path)).toBe(manual ? "resolved" : "mine");
  });
}

function branchChecks(get: () => TestRepo, isolatedRunner: Runner) {
  test("failed refresh and changed checkout stop before any push", () => {
    const repo = get();
    repo.git("switch", "main");
    repo.write(path, "first");
    repo.commitAll("first");
    const main = repo.git("rev-parse", "origin/main");
    let fail = true, sends = 0;
    const runner: Runner = { run(argv, opts) {
      if (argv[1] === "push") sends++;
      if (argv[1] === "fetch" && fail) return timeout;
      if (argv[1] === "rev-list" && !fail) {
        repo.write(path, "second");
        repo.commitAll("newer");
        fail = true;
      }
      return isolatedRunner.run(argv, opts);
    } };
    expect(pushReport(repo.dir, [], runner)).toContain("main could not be brought up to date");
    fail = false;
    expect(pushReport(repo.dir, [], runner)).toContain("checkout changed");
    expect(sends).toBe(0);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "main")).toBe(main);
  });

  test("branch-only save reconciles a lost reply without touching main", () => {
    const repo = get();
    const main = repo.git("rev-parse", "main");
    repo.write(path, "branch only");
    repo.commitAll("branch");
    const hooks = hook(repo);
    const runner: Runner = { run(argv, options) {
      const result = isolatedRunner.run(argv, options);
      if (argv[1] !== "push" || result.code) return result;
      const tip = repo.git("rev-parse", "HEAD");
      const peer = repo.git("--git-dir", repo.origin, "commit-tree", tip + "^{tree}", "-p", tip, "-m", "advance");
      repo.git("--git-dir", repo.origin, "update-ref", "refs/heads/feat", peer, tip);
      return timeout;
    } };
    expect(pushReport(repo.dir, [], runner)).toContain("saved content still current");
    expect(hooks()).toBe(1);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "main")).toBe(main);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "feat^")).toBe(repo.git("rev-parse", "HEAD"));
  });
}
