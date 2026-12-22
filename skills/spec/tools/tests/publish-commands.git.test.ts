import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { closeCheckReport } from "../commands/close-check";
import type { Runner } from "../core/run";
import { outboxDir, queueIntent } from "../record/outbox";
import { publishDocsReport } from "../commands/publish-docs";
import { pushReport } from "../commands/push";
import { interruptedSave } from "./save-restart";
import { saveRecovery } from "./save-recovery";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { managedHandoffChecks } from "./managed-handoff";
import { checkManagedReviewResult } from "./managed-review-result-remote";
import { managedSyncChecks } from "./managed-sync";
import { ghPrViewJson } from "./pr-factories";
import { routeGh, stubRunner } from "./stub-runner";

const SETTINGS = "docs/specs/_playbook/settings.md";

describe("push and publish-docs commands (real git)", () => {
  let repo: TestRepo;

  beforeEach(() => {
    repo = repoWithOrigin("spec-publish-cmd-", "main", "pilot");
    repo.write("docs/specs/a/progress.md", "- [ ] Phase 1\n");
    repo.write(SETTINGS, "---\ndocs: main\n---\n");
    repo.commitAll("spec a");
    repo.git("push", "-q", "origin", "main");
    repo.git("checkout", "-q", "-b", "feat");
  });

  afterEach(() => repo.cleanup());

  saveRecovery(() => repo, isolatedRunner);
  test("a packaged author interrupted after acceptance recovers once", () => interruptedSave(repo), 20000);
  managedHandoffChecks(() => repo, isolatedRunner);
  managedSyncChecks(() => repo, isolatedRunner);

  test("Claude invitation through local findings and fresh requester inspection", async () => {
    repo.git("switch", "-q", "main");
    await checkManagedReviewResult(repo, isolatedRunner, "branch", "local");
  }, 30_000);

  test.each(["branch", "main"] as const)("Claude invitation through confirmed publication and exact receipt (docs on %s)", async docs => {
    repo.git("switch", "-q", "main");
    await checkManagedReviewResult(repo, isolatedRunner, docs, "confirmed");
  }, 45_000);

  for (const delivery of ["userMessage", "commandExecution"] as const) {
    test.each(["branch", "main"] as const)(`Claude invitation through verified review delivery (docs on %s, ${delivery})`, async docs => {
      repo.git("switch", "-q", "main");
      await checkManagedReviewResult(repo, isolatedRunner, docs, delivery);
    }, 20_000);
  }

  const sha = () => repo.git("--git-dir", repo.origin, "rev-parse", "--short=7", "main");

  test("push prints the Remote line", () => {
    repo.write("src/a.ts", "a\n");
    repo.commitAll("code");
    expect(pushReport(repo.dir, [], isolatedRunner)).toBe("Remote: pushed feat (+1)");
  });

  test.each(["main", "branch"])("a failed file handoff needs a successful retry under docs %s", (docs) => {
    const note = "docs/specs/a/in-flight/phase-1.md";
    repo.write(SETTINGS, `---\ndocs: ${docs}\n---\n`);
    repo.write("docs/specs/a/CLAUDE.md", "# A\n");
    repo.write(note, "Pick up here.\n");
    repo.commitAll("handoff");
    const headRefOid = repo.git("rev-parse", "HEAD");
    const gh = stubRunner([[["gh", "pr", "view", "feat"], { stdout: ghPrViewJson({ headRefName: "feat", headRefOid }) }]]);
    const close = () => JSON.parse(closeCheckReport(repo.dir, ["a", "--json"], routeGh(gh, isolatedRunner))).verdict;
    repo.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
    expect(pushReport(repo.dir, [], isolatedRunner)).not.toContain("Remote: pushed");
    repo.git("remote", "set-url", "origin", repo.origin);
    expect(close()).toMatchObject({ kind: "blocked", blocker: { code: "unpushed" } });
    expect(pushReport(repo.dir, [], isolatedRunner)).toContain("Remote: pushed feat");
    if (docs === "main") {
      expect(close()).toMatchObject({ kind: "blocked", blocker: { code: "pending-docs" } });
      expect(publishDocsReport(repo.dir, ["a"], isolatedRunner)).toContain("docs → main");
    }
    expect(close().kind).toBe("pr");
    expect(repo.git("--git-dir", repo.origin, "show", `${docs === "main" ? "main" : "feat"}:${note}`)).toBe("Pick up here.");
  }, 30_000);

  test("a local branch and tag named like remote refs cannot hide an unsent commit", () => {
    repo.write("docs/specs/a/CLAUDE.md", "# A\n");
    repo.commitAll("a");
    repo.git("push", "-q", "origin", "feat", "feat:refs/heads/main");
    const headRefOid = repo.git("rev-parse", "HEAD");
    const gh = stubRunner([[["gh", "pr", "view", "feat"], { stdout: ghPrViewJson({ headRefName: "feat", headRefOid }) }]]);
    const close = () => JSON.parse(closeCheckReport(repo.dir, ["a", "--json"], routeGh(gh, isolatedRunner))).verdict;
    repo.write("src/a.ts", "only local\n");
    repo.commitAll("code");
    repo.git("branch", "origin/feat");
    repo.git("tag", "origin/main");
    expect(repo.git("rev-parse", "refs/remotes/origin/feat")).toBe(headRefOid);
    expect(close()).toMatchObject({ kind: "blocked", blocker: { code: "unpushed" } });
    repo.git("push", "-q", "origin", "feat");
    expect(close().kind).toBe("pr");
  });

  test("a board change queued during a remote check prevents a safe close", () => {
    repo.git("checkout", "-q", "main");
    repo.write("docs/specs/a/CLAUDE.md", "# A\n");
    repo.commitAll("a");
    repo.git("push", "-q", "origin", "main");
    const dir = outboxDir(repo.git("rev-parse", "--path-format=absolute", "--git-common-dir"));
    const runner: Runner = {
      run(argv, options) {
        if (argv[1] === "fetch") queueIntent(dir, { session: "earlier", command: "field", args: { spec: "a", key: "status", value: "active" } }, new Date());
        return isolatedRunner.run(argv, options);
      },
    };
    expect(JSON.parse(closeCheckReport(repo.dir, ["a", "--json"], runner)).verdict).toMatchObject({ kind: "blocked", blocker: { code: "pending-board" } });
  });

  test("publish-docs pushes the branch, publishes, pushes the merge-back, and prints one Remote line", () => {
    repo.write("docs/specs/a/progress.md", "- [x] Phase 1\n");
    repo.write("src/a.ts", "a\n");
    repo.commitAll("tick");

    const report = publishDocsReport(repo.dir, ["a"], isolatedRunner);
    expect(report).toBe(
      [`Remote: pushed feat (+2) · docs → main ${sha()}`, `published 1 file to main (${sha()}): docs/specs/a/progress.md`].join("\n"),
    );
    expect(repo.git("rev-parse", "HEAD")).toBe(repo.git("rev-parse", "origin/feat"));
  });

  test("a refused publish still reports the branch push", () => {
    const other = repo.clone("other");
    other.write("docs/specs/a/progress.md", "- [ ] Phase 1 (renamed)\n");
    other.commitAll("main edit");
    other.git("push", "-q", "origin", "main");
    repo.write("docs/specs/a/progress.md", "- [x] Phase 1\n");
    repo.commitAll("tick");

    expect(publishDocsReport(repo.dir, ["a"], isolatedRunner)).toBe(
      ["Remote: pushed feat (+1) · behind main 1", "publish-docs: diverged on main in docs/specs/a/progress.md; docs not on main — run spec.ts resolve-docs"].join("\n"),
    );
  });

  test("lost main reply survives failed readback and a superseding edit", () => {
    repo.git("checkout", "-q", "main");
    const path = "docs/specs/a/progress.md";
    repo.write(path, "mine");
    repo.commitAll("mine");
    const original = repo.git("rev-parse", "HEAD");
    let sends = 0, offline = false, fetches = 0;
    const runner: Runner = { run(argv, options) {
      if (offline && argv[1] === "ls-remote") return { code: 1, stdout: "", stderr: "offline" };
      if (argv[1] === "fetch") fetches++;
      const result = isolatedRunner.run(argv, options);
      if (argv[1] !== "push" || result.code) return result;
      sends++;
      offline = true;
      return { code: 124, stdout: "", stderr: "timed out after 10000 ms" };
    } };
    const save = () => publishDocsReport(repo.dir, ["a"], runner);
    const first = save();
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "main")).toBe(original);
    expect(first).toContain("unconfirmed");
    expect(fetches).toBe(1);
    const peer = repo.git("commit-tree", original + "^^{tree}", "-p", original, "-m", "restore original content");
    repo.git("push", "origin", peer + ":refs/heads/main");
    offline = false;
    const recovered = save();
    expect(recovered).toContain(original.slice(0, 7));
    expect(recovered).toContain("superseded");
    expect(sends).toBe(1);
    expect(repo.git("--git-dir", repo.origin, "show", "main:" + path)).toBe("- [ ] Phase 1");
    expect(repo.git("rev-parse", "HEAD")).toBe(original);
  });

  test("publishing from main needs only one push", () => {
    repo.git("checkout", "-q", "main");
    repo.write("docs/specs/a/progress.md", "- [x] Phase 1\n");
    repo.commitAll("tick on main");
    expect(publishDocsReport(repo.dir, [], isolatedRunner)).toBe("Remote: pushed main (+1)\npublish-docs: on main — the push published the docs");
  });

  test("a review on a main that origin moved past merges origin, then publishes", () => {
    repo.git("checkout", "-q", "main");
    const other = repo.clone("other");
    other.write("src/x.ts", "x\n");
    other.commitAll("main moves");
    other.git("push", "-q", "origin", "main");
    repo.write("docs/specs/a/progress.md", "- [ ] Phase 1 (reviewed)\n");
    repo.commitAll("[review] a");

    const report = publishDocsReport(repo.dir, ["a"], isolatedRunner).split("\n");
    expect(report[0]).toBe("Synced: main merged with origin/main (+1 commit)");
    expect(report[1]).toBe("Remote: pushed main (+1)");
    expect(repo.git("--git-dir", repo.origin, "show", "main:docs/specs/a/progress.md")).toBe("- [ ] Phase 1 (reviewed)");
  });

  test("errors come back as a line, never a throw", () => {
    repo.git("checkout", "-q", "--detach");
    expect(pushReport(repo.dir, [], isolatedRunner)).toBe("push: detached HEAD — check out a branch before pushing");
  });
});
