import { forgetClaims, holdInHub } from "./claims-in-hub";
import type { Worker } from "../crew/rules/crews";
import { openHub } from "../hub/open";
import { liveSession } from "./factories";
import { crewsAt, valueOf } from "./hub-fixture";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import type { Claim } from "../claims/claim";
import { gitAt } from "../core/git";
import type { Env } from "../core/env";
import type { Result } from "../core/result";
import type { RunResult } from "../core/run";
import type { LiveSession } from "../sessions/live";
import { applyPrune } from "../trees/remove-trees";
import { pruneGuard } from "../trees/prune-guard";
import { emptyFolder, gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
const head = "a".repeat(40);
const moved = "b".repeat(40);
const branch = "feat/late";

const turnOn = () => ({ ok: true as const, value: () => {} });

interface Asked { env?: Env; claudeHome?: string; codex?: Result<LiveSession[]> }

function fixture(tip = head, attrs = "branch refs/heads/" + branch, index: Partial<RunResult> = {}, inUse = "", asked: Asked = {}) {
  const path = realpathSync(join(tree.root, "target"));
  const candidate = { head, path, branch, evidence: "merged" };
  const stdout = ["worktree /main", "HEAD " + head, "branch refs/heads/main", "",
    "worktree " + path, "HEAD " + head, attrs, "", ""].join("\0");
  const runner = gitStub({ commonDir: realpathSync(tree.root), answers: [
    [["git", "-C", path, "--no-optional-locks", "ls-files", "--cached", "-v", "-s", "-z"], index],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"], { stdout }],
    [["git", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(worktreepath)%09%(symref)", "refs/heads/" + branch],
      { stdout: "refs/heads/" + branch + "\t" + tip + "\t" + inUse + "\t\n" }],
    [["ps", "-o", "pid=,lstart=", "-p", String(process.pid)], { stdout: process.pid + " start\n" }],
    [["git", "-c", "status.showUntrackedFiles=normal", "worktree", "remove", path], {}],
    [["git", "update-ref", "--no-deref", "-d", "refs/heads/" + branch, head], {}],
    ...emptyFolder(path, "/main"),
  ] });
  const guard = pruneGuard("/main", { runner, claudeHome: asked.claudeHome ?? tree.root, env: asked.env ?? {} }, asked.codex);
  return { runner, candidate, guard, apply: () => applyPrune("/main", runner, [candidate], { beforeChange: guard, turnOn }) };
}

describe("prune checks the target again before each change", () => {
  beforeEach(() => {
    tree = createTree();
    mkdirSync(join(tree.root, "target"));
    mkdirSync(join(tree.root, "sessions"));
  });
  afterEach(() => {
    forgetClaims(gitAt(tree.root, fixture().runner));
    tree.cleanup();
  });

  test("a parked session inside the candidate holds it", () => {
    const { candidate, apply, runner } = fixture();
    tree.write(`sessions/${process.pid}.json`, JSON.stringify({
      pid: process.pid, sessionId: "late", procStart: "start", updatedAt: Date.now(),
      parkedJobId: "parked", cwd: join(candidate.path, "src"), status: "idle",
    }));
    expect(apply()[0]?.kept).toContain("open there");
    expect(runner.calls.some((argv) => argv.includes("remove"))).toBeFalse();
  });

  test("a Codex thread that is open in the folder holds it, whoever cleans up", () => {
    const codex = { ok: true as const, value: [liveSession({ sessionId: "codex-t1", name: "a thread", cwd: join(fixture().candidate.path, "src") })] };
    for (const env of [{ CLAUDE_CODE_SESSION_ID: "me" }, { CODEX_THREAD_ID: "me" }])
      expect(fixture(head, undefined, undefined, undefined, { env, codex }).apply()[0]?.kept).toContain("open there");
  });

  test("without an answer from Codex a Codex session removes nothing, and a Claude session goes on", () => {
    const silent = { ok: false as const, reason: "cannot reach Codex" };
    const as = (env: Env, asked: Asked = {}) => fixture(head, undefined, undefined, undefined, { env, codex: silent, ...asked });
    const { apply, runner } = as({ CODEX_THREAD_ID: "me" });
    expect(apply()[0]?.kept).toContain("cannot reach Codex");
    expect(runner.calls.some((argv) => argv.includes("remove"))).toBeFalse();
    expect(as({ CLAUDE_CODE_SESSION_ID: "me" }).apply()[0]?.kept).toBeUndefined();
    // A computer without Claude has no folder of its sessions.
    const elsewhere = { claudeHome: "/nonexistent" };
    expect(as({ CODEX_THREAD_ID: "me" }, { ...elsewhere, codex: { ok: true, value: [] } }).apply()[0]?.kept).toBeUndefined();
    expect(as({ CLAUDE_CODE_SESSION_ID: "me" }, elsewhere).apply()[0]?.kept).toContain("sessions can't be read");
  });

  test("a folder that takes too long to read stays, and the one behind it still goes", () => {
    const slow = { ...fixture().candidate, path: "/slow" };
    const { candidate, runner, guard } = fixture();
    const late = { run: (argv: readonly string[]) => argv.includes("/slow") ? { code: 124, stdout: "", stderr: "timed out after 60000 ms" } : runner.run(argv) };
    const [first, second] = applyPrune("/main", late, [slow, candidate], { beforeChange: guard, turnOn });
    expect(first).toMatchObject({ stays: { why: "unread" } });
    expect(second).toEqual({ path: candidate.path, branch });
  });

  test("an unreadable session keeps the worktree", () => {
    tree.write("sessions/broken.json", "{");
    expect(fixture().apply()[0]?.kept).toContain("sessions can't be read");
  });

  test("a reservation between placement and claim protects just its checkout", () => {
    const { candidate, apply, runner } = fixture();
    const hub = valueOf(openHub());
    const { store, project } = crewsAt(hub, realpathSync(tree.root));
    const save = (more: Partial<Worker>) => valueOf(store.change((all) => ({ ok: true, value: { ...all, workers: [...all.workers.filter(({ id }) => id !== "pending"),
      { id: "pending", project, run: "late", host: "codex", kind: "execute", spec: "late", target: "5", title: "late execute 5", madeAt: 1, state: "uncertain", slot: 1, ...more }] } })));
    save({ cwd: candidate.path, branch });
    expect(apply()[0]?.kept).toContain("phase 5 of late");
    expect(runner.calls.some(argv => argv.includes("remove"))).toBeFalse();
    save({ cwd: "/unrelated", branch: "feat/other" });
    hub.close();
    expect(apply()[0]).toEqual({ path: candidate.path, branch });
  });

  test("an ordinary claim through another spelling of the checkout is enough", () => {
    const { candidate, apply, runner } = fixture();
    const alias = join(tree.root, "alias");
    symlinkSync(candidate.path, alias, "dir");
    const claim: Claim = { spec: "a", phase: "1", claimedAt: "now", workspace: alias, sessionId: "late" };
    holdInHub(gitAt(tree.root, runner), claim);
    expect(apply()[0]?.kept).toContain("now claimed");
  });

  test.each([
    ["detached", "detached"],
    ["other branch", "branch refs/heads/other"],
    ["locked", "branch refs/heads/feat/late\0locked"],
  ] as const)("rejects changed worktree metadata (%s)", (_, attrs) => {
    expect(fixture(head, attrs).apply()[0]?.kept).toContain("worktree changed");
  });

  test.each([[moved, ""], [head, "/another"]] as const)("an advanced or reused branch survives (%s %s)", (tip, inUse) => {
    const { apply, runner } = fixture(tip, undefined, undefined, inUse);
    expect(apply()[0]?.branchKept).toContain("branch changed");
    expect(runner.calls.some((argv) => argv.includes("update-ref"))).toBeFalse();
  });

  test.each([
    { code: 1 }, { stderr: "warning" }, { stdout: "H truncated" }, { stdout: "H \0" },
    { stdout: "H 100644 ab 0\ttracked\0X unknown\0" }, { stdout: "s 100644 ab 0\tboth-flags\0" },
  ])("an unverifiable index blocks removal and branch deletion (%j)", (index) => {
    const { apply, runner } = fixture(head, undefined, index);
    expect(apply()[0]?.stays).toBeDefined();
    expect(runner.calls.some((argv) => argv.includes("remove") || argv.includes("update-ref"))).toBeFalse();
  });

  test("a late claim against the branch blocks deletion even in another checkout", () => {
    const { candidate, guard, runner } = fixture();
    const claim: Claim = { spec: "a", phase: "1", claimedAt: "now", workspace: "/other", branch, sessionId: "late" };
    holdInHub(gitAt(tree.root, runner), claim);
    expect(guard(candidate, "delete-branch")).toContain("now claimed");
  });
});
