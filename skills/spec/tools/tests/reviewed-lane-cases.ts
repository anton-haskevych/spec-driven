import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { RECORD_REF } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { laneFixture } from "./reviewed-lane-fixture";
import type { PhaseRunners } from "./shared-phase-fixture";

export type Workspace = { repo: TestRepo; other: WorkingCopy };
type Fixture = Awaited<ReturnType<typeof laneFixture>>;
const claim = claimRef("alpha", "1");
const exactly = (f: Fixture, ref: string) => f.remote("rev-parse", ref);
const branch = (f: Fixture, name: string) => exactly(f, "refs/heads/" + name);
const counts = (f: Fixture) => [f.attempts.length, f.releases.length, f.checks.length, f.flags.snapshots];
const closed = { ok: true, value: { kind: "closed" } };
const tasks = ["Check history", "Check lane file", "Check patch"];

function landed(f: Fixture, before: string) {
  const child = exactly(f, RECORD_REF);
  expect(exactly(f, child + "^")).toBe(before);
  expect(f.remote("diff", "--name-status", before, child)).toBe("D\t" + sessionDocPath(f.own));
  expect(f.repo.git("ls-remote", "origin", claim)).toBe("");
  expect(existsSync(join(f.cwd, claimPath))).toBeFalse();
  expect(f.releases).toHaveLength(1);
  expect(branch(f, f.branch)).toBe(f.head());
  expect(branch(f, f.specBranch)).toBe(f.head());
}

function checked(f: Fixture, head: string) {
  const tree = f.repo.git("rev-parse", head + "^{tree}");
  return tasks.map(task => ({ task, head, tree, code: 0 }));
}

function leased(f: Fixture, index: number, old: string, { spec, head }: { spec: string; head: string }) {
  const argv = f.attempts[index]!;
  expect(argv).toContain("--atomic");
  expect(argv.filter(arg => arg.startsWith("--force-with-lease"))).toEqual([
    "--force-with-lease=refs/heads/" + f.branch + ":" + old,
    "--force-with-lease=refs/heads/" + f.specBranch + ":" + spec,
  ]);
  expect(argv.slice(argv.indexOf("origin") + 1)).toEqual([head + ":refs/heads/" + f.branch, head + ":refs/heads/" + f.specBranch]);
}

async function race(f: Fixture, failRetry: boolean) {
  f.advance("main", "src/main");
  const main = branch(f, "main");
  const before = f.head();
  const spec = branch(f, f.specBranch);
  const board = exactly(f, RECORD_REF);
  let competing = "";
  f.hooks.beforeSend = () => {
    if (competing) return;
    f.advance(f.specBranch, "src/other");
    competing = branch(f, f.specBranch);
  };
  if (failRetry) f.hooks.failAt = 6;
  f.start("finish");
  const result = await f.call();
  expect(f.replies[0]).toContain("(stale info)");
  const first = f.checks[0]!.head;
  const final = f.head();
  leased(f, 0, before, { spec, head: first });
  expect(f.repo.git("show", "-s", "--format=%P", first)).toBe(f.repo.git("rev-parse", first + "^") + " " + main);
  expect(f.repo.git("show", "-s", "--format=%P", first + "^")).toBe(before + " " + spec);
  expect(f.repo.git("show", "-s", "--format=%P", final)).toBe(first + " " + competing);
  const steps = [...checked(f, first), ...checked(f, final)];
  if (failRetry) steps[5]!.code = 1;
  expect(f.checks).toEqual(steps);
  if (failRetry) {
    expect(result.ok).toBeFalse();
    expect(f.attempts).toHaveLength(1);
    expect(f.releases).toBeEmpty();
    expect(branch(f, f.specBranch)).toBe(competing);
    expect(exactly(f, claim)).toBeTruthy();
    return;
  }
  expect(result).toMatchObject(closed);
  leased(f, 1, before, { spec: competing, head: final });
  expect(f.attempts).toHaveLength(2);
  landed(f, board);
  const effects = counts(f);
  expect(await f.call()).toMatchObject(closed);
  expect(counts(f)).toEqual(effects);
}

async function interrupted(f: Fixture, delivered: boolean) {
  f.start("finish");
  const before = f.refs();
  const board = exactly(f, RECORD_REF);
  f.mode.next = delivered ? "interrupt" : "absent";
  expect((await f.call()).ok).toBeFalse();
  expect(f.attempts).toHaveLength(1);
  f.mode.offline = false;
  const checks = f.checks.length;
  if (delivered) {
    const main = branch(f, "main");
    expect(f.remote("show", main + ":docs/specs/alpha/technical.md")).toBe("lane docs");
    const tree = f.remote("rev-parse", main + "^{tree}");
    const different = f.remote("commit-tree", tree, "-p", main, "-m", "same tree");
    f.remote("update-ref", "refs/heads/main", different, main);
    expect((await f.call()).ok).toBeFalse();
    expect(f.releases).toBeEmpty();
    f.remote("update-ref", "refs/heads/main", main, different);
    expect(await f.call()).toMatchObject(closed);
    landed(f, board);
  } else {
    expect((await f.call()).ok).toBeFalse();
    expect(f.refs()).toBe(before);
    const directory = join(f.common, "spec-board");
    const intent = readdirSync(directory).find(name => name.startsWith("lane-attempt-") && name.endsWith(".json"))!;
    unlinkSync(join(directory, intent));
    expect((await f.call()).ok).toBeFalse();
    expect(f.checks).toHaveLength(checks);
    f.start("another");
    expect((await f.call()).ok).toBeFalse();
    expect(f.releases).toBeEmpty();
  }
  expect(f.attempts).toHaveLength(1);
  expect(f.checks).toHaveLength(checks);
}

async function interruptedRelease(f: Fixture, lost: boolean) {
  f.start("finish");
  const board = exactly(f, RECORD_REF);
  f.mode.release = lost ? "lost" : "absent";
  expect((await f.call()).ok).toBeFalse();
  expect(f.releases).toHaveLength(1);
  expect(existsSync(join(f.cwd, claimPath))).toBeTrue();
  const effects = counts(f);
  if (lost) {
    const ref = "refs/heads/" + f.specBranch;
    const main = branch(f, "main");
    f.remote("update-ref", ref, main, f.head());
    expect((await f.call()).ok).toBeFalse();
    f.remote("update-ref", ref, f.head(), main);
    expect(await f.call()).toMatchObject(closed);
    landed(f, board);
  } else {
    expect((await f.call()).ok).toBeFalse();
    expect(exactly(f, RECORD_REF)).toBe(board);
    expect(exactly(f, claim)).toBeTruthy();
  }
  expect(counts(f)).toEqual(effects);
}

async function held(f: Fixture) {
  const before = f.refs();
  f.start("finish");
  f.flags.missing = true;
  expect((await f.call()).ok).toBeFalse();
  f.flags.missing = false;
  f.hooks.afterPrepare = () => f.start("different");
  expect((await f.call()).ok).toBeFalse();
  expect(f.checks).toBeEmpty();
  f.start("finish");
  const mapping = f.lane.commands;
  const step = mapping.get("Check patch")!;
  mapping.delete("Check patch");
  expect((await f.call()).ok).toBeFalse();
  mapping.set("Check patch", step);
  f.flags.dirty = true;
  expect((await f.call()).ok).toBeFalse();
  unlinkSync(join(f.cwd, "dirty"));
  const directory = join(f.common, "spec-board");
  const file = join(directory, readdirSync(directory).find(name => name.endsWith(".scope"))!);
  const text = readFileSync(file, "utf8");
  f.repo.write(file, text.replace("src/new.txt", "forged"));
  expect((await f.call()).ok).toBeFalse();
  expect(f.refs()).toBe(before);
  expect(f.attempts).toBeEmpty();
}

export function reviewedLaneCases(roots: Workspace[], runners: PhaseRunners) {
  const build = (i: number, docs: "branch" | "main" = "branch", done = true) => laneFixture(roots[i]!, runners, docs, done);
  test("one lane request verifies the merged tree and closes once", async () => race(await build(0), false), 360_000);
  test("renewed gates can stop the rebuilt lane", async () => race(await build(1), true), 360_000);
  test("lost lane release recovers only the original child", async () => interruptedRelease(await build(2), true), 360_000);
  test("absent release stays held", async () => interruptedRelease(await build(3), false), 360_000);
  test("interrupted docs send needs the exact commit", async () => interrupted(await build(4, "main"), true), 360_000);
  test("absent send stays held across requests", async () => interrupted(await build(5), false), 240_000);
  test("changed actor, gate set, turn, dirty checkout and altered receipt hold", async () => held(await build(6)), 240_000);
  test("local merge stays local and incomplete work retains the claim", async () => {
    const f = await build(7, "branch", false);
    const before = f.refs();
    f.start("local", "merge-back");
    expect(await f.call()).toMatchObject({ ok: true, value: { kind: "prepared", published: false } });
    expect(f.refs()).toBe(before);
    expect(f.checks).toBeEmpty();
    f.start("finish");
    expect((await f.call()).ok).toBeFalse();
    expect(branch(f, f.specBranch)).toBe(f.head());
    expect(f.releases).toBeEmpty();
    expect(exactly(f, claim)).toBeTruthy();
  }, 240_000);
  test("policy refusal never triggers lease retry", async () => {
    const f = await build(8);
    const before = f.refs();
    f.start("finish");
    f.mode.next = "rejected";
    expect((await f.call()).ok).toBeFalse();
    expect((await f.call()).ok).toBeFalse();
    expect(f.refs()).toBe(before);
    expect(f.attempts).toHaveLength(1);
    expect(f.releases).toBeEmpty();
  }, 240_000);
  test("changed push destination and conflicts both hold", async () => {
    const f = await build(9);
    f.start("finish");
    const head = f.head();
    const second = roots[8]!.repo.origin;
    f.repo.git("remote", "set-url", "--push", "origin", second);
    expect((await f.call()).ok).toBeFalse();
    f.repo.git("remote", "set-url", "--push", "origin", f.repo.origin);
    f.advance(f.specBranch, "src/alpha.ts");
    expect(await f.call()).toMatchObject({ ok: false, reason: expect.stringContaining("conflict") });
    expect(f.attempts).toBeEmpty();
    expect(f.head()).toBe(head);
    expect(exactly(f, claim)).toBeTruthy();
  }, 240_000);
}
