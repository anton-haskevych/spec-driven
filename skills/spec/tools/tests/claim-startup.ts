import { expect } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimCommand, type ClaimDeps } from "../commands/claim";
import type { TestRepo, WorkingCopy } from "./git-repo";

export async function checkInitialPublication(repo: TestRepo, tree: WorkingCopy, deps: ClaimDeps) {
  const hook = join(repo.dir, ".git/hooks/pre-push");
  const marker = join(repo.dir, ".git/hook-called");
  const before = tree.git("rev-parse", "HEAD");
  const remote = () => repo.git("--git-dir", repo.origin, "rev-parse", "feat/fresh");
  const assigned: ClaimDeps = { ...deps, assigned: true, runner: {
    run: (args, opts) => args[0] === "gh" ? { code: 1, stdout: "", stderr: "no pull requests found" } : deps.runner.run(args, opts),
  } };
  const claim = () => claimCommand(tree.dir, ["take", "a", "1"], assigned);
  const release = () => claimCommand(tree.dir, ["release", "a"], assigned);
  const spy = '#!/bin/sh\necho called >> "' + marker + '"\n';
  try {
    writeFileSync(hook, spy, { mode: 0o755 });
    expect(await claim()).toContain("Standard push completed for origin/feat/fresh at " + before);
    expect(readFileSync(marker, "utf8")).toBe("called\n");
    expect(await release()).toContain("released");
    tree.write("src/work.ts", "next commit\n");
    tree.commitAll("next");
    for (const state of ["OPEN", "MERGED", "CLOSED"]) {
      const ready: ClaimDeps = { ...assigned, runner: {
        run: (args, opts) => args[0] === "gh" ? { code: 0, stdout: JSON.stringify({ state, isDraft: false }), stderr: "" }
          : deps.runner.run(args, opts),
      } };
      const result = await claimCommand(tree.dir, ["take", "a", "1"], ready);
      expect(result).toContain(state === "OPEN" ? "defer push" : "Stop:");
      expect(remote()).toBe(before);
      expect(await release()).toContain("released");
    }
    writeFileSync(hook, spy + "exit 1\n");
    const failed = await claim();
    expect(failed).toContain("claim: took");
    expect(failed).toContain("push: git push failed");
    expect(readFileSync(marker, "utf8")).toBe("called\ncalled\n");
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "refs/spec-claims/a/1")).toHaveLength(40);
    expect(remote()).toBe(before);
    expect(await release()).toContain("released");
  } finally { rmSync(hook, { force: true }); }
}
