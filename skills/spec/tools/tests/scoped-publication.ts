import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { executionDeps } from "../commands/crew/runtime";
import { publishDocsReport } from "../commands/publish-docs";
import { gitAt } from "../core/git";
import { run } from "../dispatch";
import { unsavedPaths } from "../workspaces/changes";
import { closeAfterLook } from "./close-after-look";
import { isolatedRunner, type TestRepo } from "./git-repo";
import { cannedGh } from "./stub-runner";

const plan = "pkg/docs/specs/n/CLAUDE.md", other = "docs/specs/a/progress.md";
const oldCard = "docs/specs/_backlog/card.md", moved = "docs/specs/_backlog/done/card.md";
const original = "# Plan\n2\n3\n4\n5\n6\n7\n8\n9\n10\n";
const remote = (repo: TestRepo, ...args: string[]) => repo.git("--git-dir", repo.origin, ...args);

function mixed(repo: TestRepo) {
  repo.git("switch", "main");
  repo.write(oldCard, "card");
  repo.commitAll("existing card");
  repo.git("push", "origin", "main");
  repo.write(plan, original);
  repo.write(other, "keep here");
  repo.write("src/a.ts", "private code");
  repo.git("rm", oldCard);
  repo.write(moved, "card");
  repo.commitAll("mixed");
}

export function scopedPublication(get: () => TestRepo) {
  test.each(["publish-docs", "finish"])("mixed main %s publishes only the captured plan and literal card move during refresh", async command => {
    const repo = get();
    mixed(repo);
    const before = remote(repo, "rev-parse", "main");
    let head = "", index = "";
    const asyncRunner = cannedGh({ async run(argv, options) {
      if (!head && (argv.includes("fetch") || argv.includes("ls-remote"))) {
        repo.write(plan, original + "later\n");
        repo.commitAll("later");
        head = repo.git("rev-parse", "HEAD");
        if (command === "publish-docs") {
          repo.write(plan, original + "staged\n");
          repo.git("add", plan);
        }
        repo.write(other, "unstaged");
        index = repo.git("write-tree");
      }
      return isolatedRunner.run(argv, options);
    } }, [[["gh"], { stdout: "[]" }]]);
    const args = [command, "n", "--also", oldCard, "--also", moved];
    const report = await run(args, repo.dir, { deps: { ...executionDeps(), runner: isolatedRunner, asyncRunner } });
    expect(head).not.toBe("");
    expect(report).toContain("published");
    expect(remote(repo, "show", "main:" + plan)).toBe(original.trim());
    expect(remote(repo, "show", "-s", "--format=%P", "main")).toBe(before);
    expect(remote(repo, "diff", "--no-renames", "--name-only", before, "main").split("\n")).toEqual([oldCard, moved, plan]);
    expect(remote(repo, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/tags")).toBe("refs/heads/main");
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    expect(repo.git("write-tree")).toBe(index);
    expect(readFileSync(join(repo.dir, other), "utf8")).toBe("unstaged");
    const code = command === "finish" ? "pending-docs" : "dirty-docs";
    expect(await closeAfterLook(repo.dir, "n", { git: isolatedRunner })).toMatchObject({ kind: "blocked", open: expect.arrayContaining([expect.objectContaining({ code })]) });
  }, 30000);

  test("a clean final diff cannot publish reverted code, implicit tags or an unapproved document", () => {
    const repo = get();
    repo.git("switch", "main");
    const tip = remote(repo, "rev-parse", "main");
    repo.write("code.ts", "unrelated");
    repo.commitAll("private work");
    repo.git("rm", "code.ts");
    repo.write(plan, original);
    repo.commitAll("plan");
    repo.git("config", "push.followTags", "true");
    repo.git("tag", "-a", "private-tag", tip, "-m", "not included");
    const send = (...args: string[]) => publishDocsReport(repo.dir, ["n", ...args], isolatedRunner);
    for (const path of ["docs/specs/a", "../docs/specs/other", "code.ts"]) {
      expect(send("--also", path)).not.toContain("published");
      expect(remote(repo, "rev-parse", "main")).toBe(tip);
    }
    expect(send()).toContain("published");
    expect(remote(repo, "show", "-s", "--format=%P", "main")).toBe(tip);
    expect(remote(repo, "tag")).toBe("");
    const accepted = remote(repo, "rev-parse", "main");
    repo.write(plan, ["AK", "IA", "Q3EGRZ7LMNOPWXYZ"].join(""));
    repo.write(other, "local");
    repo.commitAll("sensitive plan");
    expect(send()).toContain("AWS key");
    expect(remote(repo, "rev-parse", "main")).toBe(accepted);
    repo.write("docs/specs/n/CLAUDE.md", "another plan");
    repo.commitAll("duplicate");
    expect(send()).toContain("ambiguous");
    expect(remote(repo, "rev-parse", "main")).toBe(accepted);
  }, 30000);

  test("an accepted local version survives peer edits, a repeat and a later deletion", async () => {
    const repo = get();
    mixed(repo);
    const save = () => publishDocsReport(repo.dir, ["n"], isolatedRunner);
    const close = () => closeAfterLook(repo.dir, "n", { git: isolatedRunner });
    expect(save()).toContain("published");
    expect(await close()).toMatchObject({ kind: "safe" });
    expect(unsavedPaths(gitAt(repo.dir, isolatedRunner), [plan, other])).toEqual({ ok: true, value: [other] });
    const peer = repo.clone("peer");
    peer.write(plan, original.replace("Plan", "Peer"));
    peer.commitAll("change line one");
    peer.git("push", "origin", "main");
    const tip = remote(repo, "rev-parse", "main");
    save();
    expect(remote(repo, "rev-parse", "main")).toBe(tip);
    repo.write(plan, original.replace("10", "ten"));
    repo.commitAll("change line ten");
    expect(save()).toContain("published");
    expect(remote(repo, "show", "main:" + plan)).toBe(original.replace("Plan", "Peer").replace("10", "ten").trim());
    repo.git("rm", plan);
    repo.commitAll("remove the plan");
    expect(save()).toContain("diverged");
    expect(remote(repo, "show", "main:" + plan)).toContain("Peer");
  }, 30000);

  test("another named request can confirm an isolated push without taking its credit", async () => {
    const repo = get();
    mixed(repo);
    let offline = false;
    const failed = { code: 124, stdout: "", stderr: "timed out" };
    const first = publishDocsReport(repo.dir, ["n"], { run(argv, options) {
      if (offline && argv[1] === "ls-remote") return failed;
      const result = isolatedRunner.run(argv, options);
      if (argv[1] !== "push" || result.code) return result;
      offline = true;
      return failed;
    } });
    expect(first).toContain("unconfirmed");
    const accepted = remote(repo, "rev-parse", "main");
    const peer = repo.clone("peer");
    peer.write(plan, "updated by peer");
    peer.commitAll("newer");
    peer.git("push", "origin", "main");
    expect(publishDocsReport(repo.dir, ["a"], isolatedRunner)).toContain(accepted.slice(0, 7));
    expect(remote(repo, "show", "main:" + other)).toBe("keep here");
    expect(await closeAfterLook(repo.dir, "n", { git: isolatedRunner })).toMatchObject({ kind: "safe" });
    expect(publishDocsReport(repo.dir, ["n"], isolatedRunner)).toContain("No new documents");
    expect(remote(repo, "show", "main:" + plan)).toBe("updated by peer");
  }, 30000);
}
