import { afterEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { dispatchLegacy, legacyEffect, legacyWriterRefusal } from "../runtime/legacy-writer";
import { gitStub, notARepoRunner } from "./stub-runner";
import { claimDocument } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
afterEach(() => tree.cleanup());

test("a legacy operation cannot enter unknown or upgraded ownership state", () => {
  tree = createTree();
  const dir = realpathSync(tree.root);
  const runner = gitStub({ commonDir: dir });
  expect(legacyWriterRefusal(dir, runner)).toBeUndefined();
  tree.write("spec-board/claims/alpha#1.json", JSON.stringify(claimDocument().record));
  expect(legacyWriterRefusal(dir, runner)).toContain("managed");
  tree.write("spec-board/claims/alpha#1.json", JSON.stringify({ spec: "alpha", phase: "1", workspace: dir, sessionId: "s", claimedAt: "now" }));
  expect(legacyWriterRefusal(dir, runner)).toBeUndefined();
  tree.write("spec-board/writer-floor.json", "{}");
  expect(legacyWriterRefusal(dir, runner)).toBeDefined();
});

function fixture() {
  tree = createTree();
  const dir = realpathSync(tree.root);
  const commonDir = join(dir, ".git");
  const runner = gitStub({ commonDir, answers: [
    [["git", "remote"], { stdout: "" }],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
      { stdout: "worktree " + dir + "\0HEAD " + "a".repeat(40) + "\0branch refs/heads/main\0\0" }],
  ] });
  return { dir, runner, commonDir };
}

const effects = [
  "launch execute a 1", "crew launch", "crew tick", "crew start", "crew tick --no-launch",
  "session end", "context resume a", "trees place a 1", "trees prune --auto", "trees prune --auto --wait",
  "page", "page --serve", "page --json --serve",
  "claim release a", "record sync", "plan apply a", "join a", "phase tick a", "pr status", "question answer a", "card add",
];

test("legacy effects refuse a floor published between preflight and admission", async () => {
  const { dir, runner } = fixture();
  const racing: Runner = {
    run(args, opts) {
      if (runner.calls.length === 1) tree.write(".git/spec-board/writer-floor.json", "{}");
      return runner.run(args, opts);
    },
  };
  const result = await legacyEffect(dir, racing, async () => { throw Error("unexpected write"); });
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("managed writer") });
});

test("all legacy effects refuse a mixed floor before dispatch", async () => {
  const { dir, runner } = fixture();
  const installations = ["codex", "claude"].map((runtime) => ({
    source: { runtime, key: "home" }, root: "/" + runtime, revision: "sha256:" + "a".repeat(64),
  }));
  tree.write(".git/spec-board/writer-floor.json", JSON.stringify({ schema: 1, contract: 1, installations }));
  for (const command of effects) {
    await expect(dispatchLegacy(dir, command.split(" "), runner, async () => "unexpected", { refusal: "none" })).rejects.toThrow("managed writer");
  }
  for (const name of ["board", "list"]) expect(await dispatchLegacy(dir, [name], runner, async () => "read", { refusal: "none" })).toBe("read");
  expect(await dispatchLegacy(dir, ["page", "c90", "--json"], runner, async () => "read", { refusal: "none" })).toBe("read");
});

test("file-only work outside a Git repository remains available", async () => {
  const { dir } = fixture();
  for (const args of [["context", "resume", "test"], ["phase", "tick"], ["launch", "prep"]]) {
    expect(await dispatchLegacy(dir, args, notARepoRunner, async () => "local", { refusal: "none" })).toBe("local");
  }
});

test("a broken repository or symlinked claim directory never looks like a standalone folder", async () => {
  const { dir, runner } = fixture();
  tree.write(".git/config", "");
  await expect(dispatchLegacy(dir, ["context"], notARepoRunner, async () => "unexpected", { refusal: "none" })).rejects.toThrow();
  tree.write(".git/spec-board/other/empty", "");
  symlinkSync("other", join(dir, ".git/spec-board/claims"));
  await expect(dispatchLegacy(dir, ["crew", "tick"], runner, async () => "unexpected", { refusal: "none" })).rejects.toThrow();
});

test("detached maintenance checks current protection even if scheduling succeeded", async () => {
  const { dir, runner } = fixture();
  const args = ["trees", "prune", "--auto"];
  expect(await dispatchLegacy(dir, args, runner, async () => "started", { refusal: "none" })).toBe("started");
  tree.write(".git/spec-board/writer-floor.json", "malformed");
  await expect(dispatchLegacy(dir, [...args, "--wait"], runner, async () => "removed", { refusal: "none" })).rejects.toThrow("managed writer");
});

test("a detached page rechecks every answer, including after a qualified claim arrives", async () => {
  const { dir, runner } = fixture();
  const send = () => legacyEffect(dir, runner, async () => "recorded");
  await dispatchLegacy(dir, ["crew", "tick"], runner, async () => {
    expect(await send()).toEqual({ ok: true, value: "recorded" });
    return "tick";
  }, { refusal: "none" });
  expect((await send()).ok).toBe(true);
  tree.write(".git/spec-board/claims/alpha#1.json", JSON.stringify(claimDocument().record));
  expect((await send()).ok).toBe(false);
});
