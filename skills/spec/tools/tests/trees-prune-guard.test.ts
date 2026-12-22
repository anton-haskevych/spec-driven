import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import type { StartingWorker } from "../crew/worker-ownership";
import { LOCAL_CODEX } from "../runtime/sessions";
import type { Claim } from "../claims/store";
import { gitAt } from "../core/git";
import type { RunResult } from "../core/run";
import { applyPrune } from "../trees/prune";
import { pruneGuard } from "../trees/prune-guard";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
const head = "a".repeat(40);
const moved = "b".repeat(40);
const branch = "feat/late";

function fixture(tip = head, attrs = "branch refs/heads/" + branch, index: Partial<RunResult> = { stdout: "H tracked\0" }, inUse = "") {
  const path = realpathSync(join(tree.root, "target"));
  const candidate = { head, path, branch, evidence: "merged" };
  const stdout = ["worktree /main", "HEAD " + head, "branch refs/heads/main", "",
    "worktree " + path, "HEAD " + head, attrs, "", ""].join("\0");
  const runner = gitStub({ commonDir: realpathSync(tree.root), answers: [
    [["git", "-C", path, "--no-optional-locks", "-c", "core.fsmonitor=false", "ls-files", "--cached", "-v", "-z"], index],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"], { stdout }],
    [["git", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(worktreepath)%09%(symref)", "refs/heads/" + branch],
      { stdout: "refs/heads/" + branch + "\t" + tip + "\t" + inUse + "\t\n" }],
    [["ps", "-o", "pid=,lstart=", "-p", String(process.pid)], { stdout: process.pid + " start\n" }],
    [["git", "-c", "core.fsmonitor=false", "worktree", "remove", path], {}],
    [["git", "update-ref", "--no-deref", "-d", "refs/heads/" + branch, head], {}],
  ] });
  const guard = pruneGuard("/main", { runner, claudeHome: tree.root });
  return { runner, candidate, guard, apply: () => applyPrune(gitAt("/main", runner), [candidate], guard) };
}

describe("prune checks the target again before each change", () => {
  beforeEach(() => {
    tree = createTree();
    mkdirSync(join(tree.root, "target"));
    mkdirSync(join(tree.root, "sessions"));
  });
  afterEach(() => tree.cleanup());

  test("a parked session inside the candidate holds it", () => {
    const { candidate, apply, runner } = fixture();
    tree.write(`sessions/${process.pid}.json`, JSON.stringify({
      pid: process.pid, sessionId: "late", procStart: "start", updatedAt: Date.now(),
      parkedJobId: "parked", cwd: join(candidate.path, "src"), status: "idle",
    }));
    expect(apply()[0]?.kept).toContain("open there");
    expect(runner.calls.some((argv) => argv.includes("remove"))).toBeFalse();
  });

  test("a read that ran out of time stops the cleanup and names the folder", () => {
    const { candidate, runner, guard } = fixture(head, undefined, { code: 124, stderr: "timed out after 10000 ms" });
    const outcomes = applyPrune(gitAt("/main", runner), [candidate, { ...candidate, path: "/next" }], guard);
    for (const { kept } of outcomes) expect(kept).toBe("prune stopped: Git did not finish reading the index of " + candidate.path);
    expect(runner.calls.filter(argv => argv.includes("ls-files"))).toHaveLength(1);
    expect(runner.calls.some(argv => argv.includes("remove"))).toBeFalse();
  });

  test("an unreadable session keeps the worktree", () => {
    tree.write("sessions/broken.json", "{");
    expect(fixture().apply()[0]?.kept).toContain("sessions can't be read");
  });

  test("a reservation between placement and claim protects just its checkout", () => {
    const { candidate, apply, runner } = fixture();
    const pending: StartingWorker = { state: "outcome-unknown", reservation: {
      source: LOCAL_CODEX, run: "run-late.md", machine: "mac", user: "anton", slot: 1,
      repository: realpathSync(tree.root), cwd: candidate.path, target: { kind: "execute", spec: "late", id: "5" },
      generation: "one", launchKey: "pending", revision: "sha256:" + "a".repeat(64),
      checkout: { branch, head, hold: false },
    } };
    const save = () => tree.write("spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers: [pending] }));
    save();
    expect(apply()[0]?.kept).toContain("reserved");
    expect(runner.calls.some(argv => argv.includes("remove"))).toBeFalse();
    pending.reservation.cwd = "/unrelated";
    pending.reservation.checkout = { branch: "feat/other", head, hold: false };
    save();
    expect(apply()[0]).toEqual({ path: candidate.path, branch });
  });

  test("an ordinary claim through another spelling of the checkout is enough", () => {
    const { candidate, apply } = fixture();
    const alias = join(tree.root, "alias");
    symlinkSync(candidate.path, alias, "dir");
    const claim: Claim = { spec: "a", phase: "1", claimedAt: "now", workspace: alias, sessionId: "late" };
    tree.write("spec-board/claims/a#1.json", JSON.stringify(claim));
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
    { stdout: "H tracked\0X unknown\0" }, { stdout: "s both-flags\0" },
  ])("an unverifiable index blocks removal and branch deletion (%j)", (index) => {
    const { apply, runner } = fixture(head, undefined, index);
    expect(apply()[0]?.kept).toContain("index may hide edits");
    expect(runner.calls.some((argv) => argv.includes("remove") || argv.includes("update-ref"))).toBeFalse();
  });

  test("a late claim against the branch blocks deletion even in another checkout", () => {
    const { candidate, guard } = fixture();
    const claim: Claim = { spec: "a", phase: "1", claimedAt: "now", workspace: "/other", branch, sessionId: "late" };
    tree.write("spec-board/claims/a#1.json", JSON.stringify(claim));
    expect(guard(candidate, "delete-branch")).toContain("now claimed");
  });
});
