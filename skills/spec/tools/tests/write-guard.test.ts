import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { dispatchGuarded, guardedWrite } from "../runtime/write-guard";
import { newerPlugin } from "./newer-plugin";
import { gitStub, notARepoRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let newer: ReturnType<typeof newerPlugin>;
beforeEach(() => { newer = newerPlugin(); });
afterEach(() => {
  tree.cleanup();
  newer[Symbol.dispose]();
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
  return { dir, runner };
}

const effects = [
  "launch execute a 1", "crew launch", "crew tick", "crew start", "crew tick --no-launch",
  "session end", "context resume a", "trees place a 1", "trees prune --auto", "trees prune --auto --wait",
  "page", "page --serve", "page --json --serve",
  "claim release a", "record export a", "plan apply a", "join a", "phase tick a", "pr status", "question answer a", "card add",
];

test("a command stops when a newer plugin starts while it still finds out whether it may write", async () => {
  const { dir, runner } = fixture();
  const refusal = () => { newer.start(); return undefined; };
  await expect(dispatchGuarded(dir, ["phase", "tick", "a"], runner, async () => { throw Error("unexpected write"); }, { refusal })).rejects.toThrow("older plugin");
});

test("a command that lost its work writes nothing and says why", async () => {
  const { dir, runner } = fixture();
  const lost = dispatchGuarded(dir, ["phase", "tick", "a"], runner, async () => { throw Error("unexpected write"); }, { refusal: () => "somebody else has it" });
  await expect(lost).rejects.toThrow("writer protection: phase tick · somebody else has it");
});

test("an older plugin changes nothing and still reads. The floor of the versions before it means nothing to it", async () => {
  const { dir, runner } = fixture();
  tree.write(".git/spec-board/writer-floor.json", "{}");
  expect(await dispatchGuarded(dir, ["phase", "tick", "a"], runner, async () => "ticked", { refusal: "none" })).toBe("ticked");
  newer.start();
  for (const command of effects) {
    await expect(dispatchGuarded(dir, command.split(" "), runner, async () => "unexpected", { refusal: "none" })).rejects.toThrow("older plugin");
  }
  for (const name of ["board", "list"]) expect(await dispatchGuarded(dir, [name], runner, async () => "read", { refusal: "none" })).toBe("read");
  expect(await dispatchGuarded(dir, ["page", "c90", "--json"], runner, async () => "read", { refusal: "none" })).toBe("read");
});

test("file-only work outside a Git repository remains available", async () => {
  const { dir } = fixture();
  for (const args of [["context", "resume", "test"], ["phase", "tick"], ["launch", "prep"]]) {
    expect(await dispatchGuarded(dir, args, notARepoRunner, async () => "local", { refusal: "none" })).toBe("local");
  }
});

test("a broken repository never looks like a standalone folder", async () => {
  const { dir } = fixture();
  tree.write(".git/config", "");
  await expect(dispatchGuarded(dir, ["context"], notARepoRunner, async () => "unexpected", { refusal: "none" })).rejects.toThrow();
});

test("detached maintenance checks current protection even if scheduling succeeded", async () => {
  const { dir, runner } = fixture();
  const args = ["trees", "prune", "--auto"];
  expect(await dispatchGuarded(dir, args, runner, async () => "started", { refusal: "none" })).toBe("started");
  newer.start();
  await expect(dispatchGuarded(dir, [...args, "--wait"], runner, async () => "removed", { refusal: "none" })).rejects.toThrow("older plugin");
});

test("a process that goes on for long asks before every write", async () => {
  fixture();
  const write = () => guardedWrite(async () => "recorded");
  expect(await write()).toEqual({ ok: true, value: "recorded" });
  newer.start();
  expect(await write()).toMatchObject({ ok: false, reason: expect.stringContaining("older plugin") });
});
