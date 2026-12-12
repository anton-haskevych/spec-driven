import { afterEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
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
  return { dir, runner: gitStub({ commonDir: join(dir, ".git") }) };
}

const effects = [
  "launch execute a 1", "crew launch", "crew tick", "crew start", "crew tick --no-launch",
  "session end", "context resume a", "trees place a 1", "trees prune --auto", "trees prune --auto --wait",
  "claim release a", "record sync", "plan apply a", "join a", "phase tick a", "pr status", "question answer a", "card add",
];

test("an active launch does not exclude context reads or claims on unrelated phases", async () => {
  const { dir, runner } = fixture();
  const release = Promise.withResolvers<string>();
  const launch = dispatchLegacy(dir, ["launch", "execute", "a", "1"], runner, () => release.promise);
  try {
    for (const args of [["context", "resume", "b"], ["claim", "take", "b", "2"], ["crew", "check"]]) {
      expect(await dispatchLegacy(dir, args, runner, async () => "ready")).toBe("ready");
    }
  } finally { release.resolve("started"); }
  expect(await launch).toBe("started");
});

test("all legacy effects refuse a mixed floor before dispatch", async () => {
  const { dir, runner } = fixture();
  const installations = ["codex", "claude"].map((runtime) => ({
    source: { runtime, key: "home" }, root: "/" + runtime, revision: "sha256:" + "a".repeat(64),
  }));
  tree.write(".git/spec-board/writer-floor.json", JSON.stringify({ schema: 1, contract: 1, installations }));
  for (const command of effects) {
    await expect(dispatchLegacy(dir, command.split(" "), runner, async () => "unexpected")).rejects.toThrow("managed writer");
  }
  for (const name of ["board", "list"]) expect(await dispatchLegacy(dir, [name], runner, async () => "read")).toBe("read");
});

test("file-only work outside a Git repository remains available", async () => {
  const { dir } = fixture();
  for (const args of [["context", "resume", "test"], ["phase", "tick"], ["launch", "prep"]]) {
    expect(await dispatchLegacy(dir, args, notARepoRunner, async () => "local")).toBe("local");
  }
});

test("a broken repository or symlinked claim directory never looks like a standalone folder", async () => {
  const { dir, runner } = fixture();
  tree.write(".git/config", "");
  await expect(dispatchLegacy(dir, ["context"], notARepoRunner, async () => "unexpected")).rejects.toThrow();
  tree.write(".git/spec-board/other/empty", "");
  symlinkSync("other", join(dir, ".git/spec-board/claims"));
  await expect(dispatchLegacy(dir, ["crew", "tick"], runner, async () => "unexpected")).rejects.toThrow();
});

test("detached maintenance checks current protection even if scheduling succeeded", async () => {
  const { dir, runner } = fixture();
  const args = ["trees", "prune", "--auto"];
  expect(await dispatchLegacy(dir, args, runner, async () => "started")).toBe("started");
  tree.write(".git/spec-board/writer-floor.json", "malformed");
  await expect(dispatchLegacy(dir, [...args, "--wait"], runner, async () => "removed")).rejects.toThrow("managed writer");
});

test("a detached page rechecks every answer, including after a qualified claim arrives", async () => {
  const { dir, runner } = fixture();
  const send = () => legacyEffect(dir, runner, async () => "recorded");
  await dispatchLegacy(dir, ["crew", "tick"], runner, async () => {
    expect(await send()).toEqual({ ok: true, value: "recorded" });
    return "tick";
  });
  expect((await send()).ok).toBe(true);
  tree.write(".git/spec-board/claims/alpha#1.json", JSON.stringify(claimDocument().record));
  expect((await send()).ok).toBe(false);
});
