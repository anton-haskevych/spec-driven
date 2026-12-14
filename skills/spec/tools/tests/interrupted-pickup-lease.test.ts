import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner, RunResult } from "../core/run";
import { withInterruptedPublication, withPublicationLease, withWorkspaceLease } from "../workspaces/coordination";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("publication-lease-"); });
afterEach(() => tree.cleanup());

function fixture() {
  const git = gitStub({ commonDir: tree.root });
  const lock = join(tree.root, "spec-board", "workspace.lock");
  const dir = "/fixture";
  const runner = (result: RunResult): Runner => ({
    run(argv, options) {
      if (argv[0] !== "ps") return git.run(argv, options);
      expect(argv).toEqual(["ps", "-o", "pid=,lstart=", "-p", String(process.pid)]);
      return result;
    },
  });
  return { dir, git, lock, runner };
}

const evidence = "same native turn, intent and claim";
const publish = "a".repeat(40);
const absent = { code: 1, stdout: "", stderr: "" };

test("only a live lease can bind one publication, and a listed, inaccessible or reused PID cannot be reclaimed", async () => {
  const { dir, lock, runner, git } = fixture();
  const calls: string[] = [];
  const never = async () => { calls.push("dispatch"); return { ok: true, value: true } as const; };
  const result = await withPublicationLease(dir, git, async (verify, seal) => {
    expect(seal("HEAD", evidence)).toBeFalse();
    expect(seal(publish, evidence)).toBeTrue();
    expect(seal(publish, "different")).toBeFalse();
    const text = readFileSync(lock, "utf8");
    expect(text).not.toContain(evidence);
    expect(text).toContain(publish);
    for (const ps of [
      { ...absent, code: 0, stdout: process.pid + " later start" }, { ...absent, stderr: "permission denied" },
      { ...absent, stdout: "unexpected" }, { ...absent, code: 2 }, absent,
    ]) {
      expect((await withInterruptedPublication(dir, runner(ps), evidence, never)).ok).toBeFalse();
      expect(readFileSync(lock, "utf8")).toBe(text);
    }
    expect((await withInterruptedPublication(dir, runner(absent), "changed", never)).ok).toBeFalse();
    expect((await withWorkspaceLease(dir, git, never)).ok).toBeFalse();
    return verify();
  });
  expect(result.ok).toBeTrue();
  expect(existsSync(lock)).toBeFalse();
  expect(calls).toBeEmpty();
});

test("missing, malformed and replaced locks never become a publication lease", async () => {
  const { dir, lock, runner, git } = fixture();
  let count = 0;
  const recover = () => withInterruptedPublication(dir, runner(absent), evidence, async () => {
    count++;
    return { ok: true, value: true };
  });
  expect((await recover()).ok).toBeFalse();
  const changed = await withPublicationLease(dir, git, async (verify, seal) => {
    expect(seal(publish, evidence)).toBeTrue();
    const text = readFileSync(lock, "utf8");
    for (const other of ["", crypto.randomUUID(), text.replace("publish-" + process.pid, "publish-0"),
      text.replace(publish, "b".repeat(40)), text + "x"]) {
      writeFileSync(lock, other);
      expect((await recover()).ok).toBeFalse();
      expect(readFileSync(lock, "utf8")).toBe(other);
    }
    return verify();
  });
  expect(changed.ok).toBeFalse();
  expect(count).toBe(0);
});
