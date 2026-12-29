import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveDocsReport } from "../commands/resolve-docs";
import { resolutionLines } from "../publish/resolve-docs-render";
import { staleTrees } from "../publish/resolve-docs-tree";
import { gitStub } from "./stub-runner";

const TREE = "/trees/.resolve-docs-s1";
const HOUR = 60 * 60 * 1000;

describe("resolutionLines", () => {
  test("a conflict names absolute paths, the round, and the exact commit in the tree", () => {
    expect(resolutionLines({ kind: "conflict", tree: TREE, paths: [`${TREE}/docs/specs/a/design.md`], round: 2 })).toEqual([
      `resolve-docs: conflicts in ${TREE}/docs/specs/a/design.md (round 2/3) — edit them there, not in this checkout (keep both sides' changes; for a single value take the newer), then git -C ${TREE} commit -a --no-edit, then spec.ts resolve-docs --push`,
    ]);
  });

  test("a clean re-merge after a lost lease says to push again", () => {
    expect(resolutionLines({ kind: "conflict", tree: TREE, paths: [], round: 2 }, "alpha")[0]).toEndWith("then spec.ts resolve-docs alpha --push");
  });

  test("out of rounds says to stop", () => {
    expect(resolutionLines({ kind: "stuck", tree: TREE, paths: ["docs/specs/a/design.md"] })).toEqual([
      "resolve-docs: still conflicting after 3 rounds in docs/specs/a/design.md — your resolution stays in /trees/.resolve-docs-s1; stop and report Blocked:",
    ]);
  });

  test("pushed: caught up, or the catch-up's refusal on its own line", () => {
    const sha = "abcdef1234567";
    expect(resolutionLines({ kind: "pushed", sha, caughtUp: { ok: true, value: { checkout: "feat", lines: ["Remote: pushed feat (+2)"] } } })).toEqual(["Resolved: docs on main (abcdef1) · feat caught up", "Remote: pushed feat (+2)"]);
    expect(resolutionLines({ kind: "pushed", sha, caughtUp: { ok: false, reason: "local edits" } })).toEqual(["Resolved: docs on main (abcdef1)", "resolve-docs: this checkout didn't catch up: local edits"]);
  });
});

describe("staleTrees", () => {
  const trees = [
    { path: TREE, branch: "spec-driven/resolve-docs-s1" },
    { path: "/trees/.resolve-docs-old", branch: "spec-driven/resolve-docs-old" },
    { path: "/trees/.resolve-docs-new", branch: "spec-driven/resolve-docs-new" },
    { path: "/trees/.resolve-docs-lost", branch: "spec-driven/resolve-docs-lost" },
    { path: "/trees/feat", branch: "feat/x" },
  ];
  const ages: Record<string, number | undefined> = { "/trees/.resolve-docs-old": 25 * HOUR, "/trees/.resolve-docs-new": HOUR };

  test("other sessions' resolve-docs trees a day old; never its own, a real tree, or one whose age nobody can tell", () => {
    expect(staleTrees(trees, TREE, (dir) => ages[dir]).map(({ path }) => path)).toEqual(["/trees/.resolve-docs-old"]);
  });
});

describe("resolveDocsReport", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "resolve-docs-"));
    mkdirSync(join(dir, "docs/specs/_playbook"), { recursive: true });
    writeFileSync(join(dir, "docs/specs/_playbook/settings.md"), "---\ndocs: main\n---\n");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const deps = (branch: string | null) => ({
    runner: gitStub({ commonDir: join(dir, ".git"), answers: branch === null ? [[["git", "symbolic-ref", "--short", "-q", "HEAD"], { code: 1 }]] : [] }),
    env: {},
    home: dir,
    now: new Date(),
  });

  test("refuses a detached HEAD before touching anything", () => {
    expect(resolveDocsReport(dir, [], deps(null))).toBe("resolve-docs: detached HEAD — check out a branch first");
  });

  test("rejects stray arguments", () => {
    expect(resolveDocsReport(dir, ["a", "b"], deps("feat/x"))).toBe("usage: resolve-docs [<spec-name>] [--push]");
  });
});
