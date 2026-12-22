import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { treesCommand } from "../commands/trees";
import { launchScope } from "../crew/pickup-scope";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { beginPruneRun, recordPruneRun } from "../trees/prune-background";
import { recordedState, takeClearedNotices } from "../workspaces/abandoned-lock";
import { crewLeaseProblem, withCrewLease, withWorkspaceLease } from "../workspaces/coordination";
import { closingCrew } from "./closing-crew";
import { hangingCommand } from "./stopped-writer";
import { asyncStubRunner, gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("stopped-writer-"); takeClearedNotices(); });
afterEach(() => tree.cleanup());

const CLEANUP = ["trees", "prune", "--auto", "--wait", "--spec", "alpha"];
const locks = (repository: string) => readdirSync(join(repository, "spec-board")).filter(name => /^(workspace\.|lock-owner-|pass-)/.test(name));

function fixture() {
  const repository = realpathSync(tree.root);
  const git = gitStub({ commonDir: repository });
  const write = () => withWorkspaceLease(repository, git, async verify => verify());
  return { repository, git, write, state: join(repository, "spec-board") };
}

test.each(["SIGTERM", "SIGKILL"] as const)("a cleanup stopped with %s no longer blocks a close-out on its spec", async signal => {
  const f = await closingCrew(tree);
  const repository = join(f.root, ".git");
  const cleanup = await hangingCommand(repository, f.root, CLEANUP);
  try {
    expect(await f.close()).toMatchObject({ ok: false, reason: expect.stringContaining(`process ${cleanup.pid} is still running`) });
    await cleanup.stop(signal);
    const survivor = `left by process ${cleanup.pid}, which has ended · process ${cleanup.started} it started is still running (sleep)`;
    expect(await f.close()).toMatchObject({ ok: false, reason: expect.stringContaining(survivor) });
    expect(f.targets()).toEqual(["1", "2"]);
  } finally { await cleanup.finish(); }
  expect(await f.close()).toMatchObject({ ok: true });
  expect(f.targets()).toEqual(["2"]);
  expect(takeClearedNotices()).toEqual(["Lock cleared: alpha · left by a stopped cleanup. Nothing to do."]);
  expect(locks(repository)).toEqual([]);
  // Its job is free as well.
  const again = await treesCommand(f.root, ["prune", "--auto", "--spec", "alpha"], { runner: gitStub({ commonDir: repository }),
    asyncRunner: asyncStubRunner([]), env: {}, home: f.root, claudeHome: f.root, spawner: () => process.pid });
  expect(again).toStartWith("Pruning merged trees in the background");
});

test("a stopped command without a scope blocks nobody, and a preview only looks", async () => {
  const { repository, git, write } = fixture();
  const command = await hangingCommand(repository, repository, ["crew", "tick"], { crew: "x" });
  await command.stop("SIGKILL");
  await command.finish();
  const before = locks(repository);
  expect(before.some(name => name === "workspace.lock")).toBeTrue();
  const scope = launchScope(repository, { kind: "execute", spec: "alpha", id: "1" });
  expect(crewLeaseProblem(repository, scope)).toBeUndefined();
  expect(locks(repository)).toEqual(before);
  const tick = () => dispatchLegacy(repository, ["crew", "tick"], git, async () => "Tick", { refusal: "none" });
  expect(await tick()).toBe("Lock cleared: workspace.lock · left by a stopped `crew tick`. Nothing to do.\nTick");
  expect(await write()).toMatchObject({ ok: true });
  expect(locks(repository)).toEqual([]);
});

test.each([false, true])("a command that ended inside its lock is recoverable by anyone (reacquired %s)", async resumed => {
  const { repository, write } = fixture();
  const tool = (path: string) => JSON.stringify(join(import.meta.dir, path + ".ts"));
  const child = Bun.spawn([process.execPath, "-e", `
    import { betweenWrites } from ${tool("../workspaces/admission")};
    import { gitStub } from ${tool("stub-runner")};
    import { legacyEffect } from ${tool("../runtime/legacy-writer")};
    const repository = ${JSON.stringify(repository)};
    await legacyEffect(repository, gitStub({ commonDir: repository }), async () => {
      if (${resumed}) await betweenWrites(async () => {});
      process.exit(42);
    });
  `], { detached: true, stdin: "ignore", stdout: "ignore", stderr: "inherit" });
  expect(await child.exited).toBe(42);
  expect(locks(repository)).toHaveLength(2);
  expect(await write()).toMatchObject({ ok: true });
  expect(locks(repository)).toEqual([]);
});

test("without a readable process list the lock is taken, and then nobody clears it", async () => {
  const { repository, write } = fixture();
  const bin = join(repository, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const command = await hangingCommand(repository, repository, ["crew", "tick"], { env: { PATH: bin + ":" + process.env.PATH }, crew: "x" });
  await command.stop("SIGKILL");
  await command.finish();
  expect(locks(repository).some(name => name.startsWith("lock-owner-"))).toBeFalse();
  expect(await write()).toMatchObject({ ok: false, reason: expect.stringContaining("no record of who left it") });
});

test("a dead process's record never clears someone else's lock", async () => {
  const { repository, write, state } = fixture();
  const command = await hangingCommand(repository, repository, ["crew", "tick"], { crew: "x" });
  await command.stop("SIGKILL");
  await command.finish();
  const nonce = locks(repository).find(name => name.startsWith("lock-owner-"))!.slice(11, 47);
  expect(recordedState(state, nonce)).toEqual({ kind: "abandoned" });
  // An older version holds the shared name now and leaves no record.
  const other = crypto.randomUUID();
  writeFileSync(join(state, "workspace.lock"), other);
  expect(await write()).toMatchObject({ ok: false, reason: expect.stringContaining("no record of who left it") });
  expect(existsSync(join(state, "workspace.lock"))).toBeTrue();
});

test("a pass recorded by an older version clears the same way", async () => {
  const { repository, write, state } = fixture();
  mkdirSync(state);
  const ended = Bun.spawn(["true"], { detached: true });
  await ended.exited;
  const nonce = crypto.randomUUID();
  const file = `workspace.legacy-${ended.pid}-${nonce}`;
  writeFileSync(join(state, file), nonce);
  writeFileSync(join(state, file + ".lock"), "");
  const launcher = { host: (await import("node:os")).hostname(), pid: ended.pid, group: ended.pid, started: "Mon Dec 21 10:00:00 2026", peers: [], nonce, instance: ["1", "2", "3", "4"], launchKey: "alpha" };
  writeFileSync(join(state, `pass-${"a".repeat(64)}-${nonce}`), JSON.stringify({ launcher, scope: "" }));
  expect(await write()).toMatchObject({ ok: true });
  expect(locks(repository)).toEqual([]);
});

test("two writers that find the same dead lock never run together", async () => {
  const { repository, git } = fixture();
  const command = await hangingCommand(repository, repository, ["crew", "tick"], { crew: "x" });
  await command.stop("SIGKILL");
  await command.finish();
  let inside = 0;
  const enter = () => withCrewLease(repository, git, async () => {
    expect(++inside).toBe(1);
    await Bun.sleep(5);
    inside--;
    return { ok: true, value: true };
  });
  const results = await Promise.all([enter(), enter(), enter()]);
  expect(results.some(result => result.ok)).toBeTrue();
});

const inPrune = (dir: string, act: string) => {
  const tool = (path: string) => JSON.stringify(join(import.meta.dir, path + ".ts"));
  const child = Bun.spawn([process.execPath, "-e", `
    import { mkdirSync } from "node:fs";
    import { crewLock } from ${tool("../claims/crew-lock")};
    import { beginPruneRun, startBackgroundPrune } from ${tool("../trees/prune-background")};
    const dir = ${JSON.stringify(dir)};
    const stop = () => { process.kill(process.pid, "SIGKILL"); Bun.sleepSync(1000); };
    ${act}
  `], { detached: true, stdin: "ignore", stdout: "ignore", stderr: "inherit" });
  return child.exited;
};

test.each([
  ["before its cleanup started", "startBackgroundPrune(dir, dir, stop, []);"],
  ["while the cleanup ran", "beginPruneRun(dir, undefined); stop();"],
  ["while it changed the job", "mkdirSync(dir, { recursive: true }); crewLock(dir + '/running.lock'); stop();"],
])("a cleanup stopped %s does not hold the next one", async (_, act) => {
  const dir = join(fixture().state, "prune", "alpha");
  expect(await inPrune(dir, act)).toBe(137);
  expect(readdirSync(dir)).not.toEqual([]);
  const begun = beginPruneRun(dir, undefined);
  if (!begun.ok) throw Error(begun.reason);
  expect(recordPruneRun(begun.value, "finished")).toBe("finished");
  expect(readdirSync(dir)).toEqual(["last.txt"]);
});
