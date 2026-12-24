import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { treesCommand, type TreesDeps } from "../commands/trees";
import { stateDirIn } from "../core/git";
import { beginPruneRun, pruneRunRefusal, recordPruneRun, startBackgroundPrune, type Spawner } from "../trees/prune-background";
import { asyncStubRunner, gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let dir: string;
const dead = 99_999_999;
const launched = "Pruning merged trees in the background";
const pid = () => join(dir, "running.pid");
const job = () => join(dir, "running.json");
const summary = () => join(dir, "last.txt");
const text = (path: string) => readFileSync(path, "utf8");
const start = (spawn: Spawner) => startBackgroundPrune(tree.root, dir, spawn, []);

beforeEach(() => {
  tree = createTree();
  dir = stateDirIn(tree.root, "prune", "alpha");
});
afterEach(() => tree.cleanup());

function launch(child = process.pid): string {
  let token: string | undefined;
  expect(start((_, options) => {
    token = options.pruneToken;
    return child;
  })).toStartWith(launched);
  if (!token) throw Error("missing prune token");
  return token;
}

function joinRun(token: string) {
  const result = beginPruneRun(dir, token);
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

function command(token?: string) {
  const runner = gitStub({ commonDir: tree.root, defaultBranch: null });
  const deps: TreesDeps = { runner, asyncRunner: asyncStubRunner([]), env: { SPEC_PRUNE_TOKEN: token }, home: tree.root, claudeHome: tree.root };
  return { runner, result: treesCommand(tree.root, ["prune", "--auto", "--wait", "--spec", "alpha"], deps) };
}

test("the handoff command launches one detached prune, reports the last result and blocks a second launch", async () => {
  const calls: (readonly string[])[] = [];
  const deps: TreesDeps = {
    runner: gitStub({ commonDir: tree.root }), asyncRunner: asyncStubRunner([]), env: {}, home: tree.root, claudeHome: tree.root,
    spawner: argv => { calls.push(argv); return process.pid; },
  };
  const run = () => treesCommand(tree.root, ["prune", "--auto", "--spec", "alpha"], deps);
  mkdirSync(dir, { recursive: true });
  writeFileSync(summary(), "Pruned 2 merged trees (a, b)\n");
  expect(await run()).toBe(launched + " · last run: Pruned 2 merged trees (a, b)");
  expect(calls[0]?.slice(-6)).toEqual(["trees", "prune", "--auto", "--wait", "--spec", "alpha"]);
  expect(calls[0]?.at(-7)).toEndWith("/tools/spec.ts");
  expect(await run()).toBe("Pruning merged trees: still running from an earlier handoff · last run: Pruned 2 merged trees (a, b)");
  expect(calls).toHaveLength(1);
});

test("reserves before spawning, even for another handoff inside the spawner", () => {
  let calls = 0;
  let nested = "";
  const spawn: Spawner = () => { calls++; return process.pid; };
  expect(start(() => {
    nested = start(spawn);
    return process.pid;
  })).toBe(launched);
  expect(calls).toBe(0);
  expect(nested).toContain("uncertain");
  expect(text(pid())).toBe(String(process.pid));
});

test("a child can finish before spawn returns without leaving a phantom PID", () => {
  let line: string | undefined;
  start((_, { pruneToken }) => {
    if (pruneToken) line = recordPruneRun(joinRun(pruneToken), "finished");
    return process.pid;
  });
  expect(line).toBe("finished");
  expect(text(summary())).toBe("finished");
  expect(existsSync(job())).toBeFalse();
  expect(existsSync(pid())).toBeFalse();
  launch();
});

test("a late spawn acknowledgement leaves a replacement job alone", () => {
  let next: string | undefined;
  start((_, { pruneToken }) => {
    if (pruneToken) recordPruneRun(joinRun(pruneToken), "first");
    next = launch();
    return dead;
  });
  expect(next).toBeDefined();
  expect(text(pid())).toBe(String(process.pid));
  expect(beginPruneRun(dir, next).ok).toBeTrue();
});

test.each(["throw", "missing", "invalid"])("an uncertain spawn (%s) stays reserved until the child joins", (mode) => {
  let token = "";
  expect(start((_, options) => {
    token = options.pruneToken ?? "";
    if (mode === "throw") throw Error("lost response");
    return mode === "missing" ? undefined : 0;
  })).toContain("uncertain");
  utimesSync(job(), 0, 0);
  const prior = text(job());
  expect(start(() => process.pid)).toContain("uncertain");
  expect(text(job())).toBe(prior);
  expect(recordPruneRun(joinRun(token), "recovered")).toBe("recovered");
  launch();
});

test("a stale or replayed child cannot preview, join twice or complete the replacement", async () => {
  const stale = launch(dead);
  const token = launch();
  for (const child of [stale, token]) {
    if (child === token) joinRun(token);
    const { runner, result } = command(child);
    expect(await result).toContain("reservation changed");
    expect(runner.calls).toHaveLength(1);
  }
  expect(text(job())).toContain(token);
  expect(text(pid())).toBe(String(process.pid));
  expect(existsSync(summary())).toBeFalse();
});

test("a wrong child PID cannot join an acknowledged launch", () => {
  const token = launch(dead);
  expect(beginPruneRun(dir, token).ok).toBeFalse();
  expect(text(pid())).toBe(String(dead));
});

test("replacement during preview invalidates the old run, even when the PID is reused", () => {
  const old = joinRun(launch());
  expect(pruneRunRefusal(old)).toBeUndefined();
  rmSync(job());
  rmSync(pid());
  const next = joinRun(launch());
  expect(pruneRunRefusal(old)).toContain("reservation changed");
  expect(recordPruneRun(old, "late failure")).toContain("reservation changed");
  expect(pruneRunRefusal(next)).toBeUndefined();
  expect(recordPruneRun(next, "new result")).toBe("new result");
  recordPruneRun(old, "late success");
  expect(text(summary())).toBe("new result");
});

test("a foreground run cannot retire a background job, and either owner can report a failed preview", async () => {
  const token = launch();
  const foreground = command();
  expect(await foreground.result).toContain("still running");
  expect(foreground.runner.calls).toHaveLength(1);
  expect(text(job())).toContain(token);
  for (const child of [token, undefined]) {
    const line = await command(child).result;
    expect(line).toContain("no default branch");
    expect(text(summary())).toBe(line);
    expect(existsSync(pid())).toBeFalse();
    expect(existsSync(job())).toBeFalse();
  }
});

test("preserves a live legacy PID and reclaims a proved dead one", () => {
  tree.write("spec-board/prune/alpha/running.pid", String(process.pid));
  expect(start(() => dead)).toContain("still running");
  expect(text(pid())).toBe(String(process.pid));
  tree.write("spec-board/prune/alpha/running.pid", String(dead));
  launch();
  expect(text(pid())).toBe(String(process.pid));
});

test("dead PID alone cannot release an admitted job with possible outstanding children", () => {
  const { token } = joinRun(launch());
  const raw = JSON.stringify({ schemaVersion: 1, token, state: "running", pid: dead });
  tree.write("spec-board/prune/alpha/running.json", raw);
  tree.write("spec-board/prune/alpha/running.pid", String(dead));
  expect(start(() => process.pid)).toContain("uncertain");
  expect(text(job())).toBe(raw);
});

test("a malformed launch token cannot be used to join or replace a job", () => {
  const token = "invalid";
  tree.write("spec-board/prune/alpha/running.json", JSON.stringify({ schemaVersion: 1, token, state: "pending" }));
  expect(beginPruneRun(dir, token).ok).toBeFalse();
  const raw = JSON.stringify({ schemaVersion: 1, token, state: "launched", pid: dead });
  tree.write("spec-board/prune/alpha/running.json", raw);
  tree.write("spec-board/prune/alpha/running.pid", String(dead));
  expect(start(() => process.pid)).toContain("uncertain");
  expect(text(job())).toBe(raw);
});

test("a replaced PID invalidates completion even if the token is unchanged", () => {
  const run = joinRun(launch());
  tree.write("spec-board/prune/alpha/running.pid", String(dead));
  expect(recordPruneRun(run, "finished")).toContain("reservation changed");
  expect(text(pid())).toBe(String(dead));
  expect(text(job())).toContain(run.token);
  expect(existsSync(summary())).toBeFalse();
});

test.each(["", "invalid", "2147483648", "1.2"])("unknown legacy PID %j blocks launch", (bad) => {
  tree.write("spec-board/prune/alpha/running.pid", bad);
  expect(start(() => process.pid)).toContain("uncertain");
  expect(text(pid())).toBe(bad);
});

test("unsupported job state and an abandoned transition lock cannot authorize launch", () => {
  const future = JSON.stringify({ schemaVersion: 2 });
  tree.write("spec-board/prune/alpha/running.json", future);
  tree.write("spec-board/prune/alpha/running.pid", String(dead));
  expect(start(() => process.pid)).toContain("uncertain");
  expect(text(job())).toBe(future);
  rmSync(job());
  mkdirSync(join(dir, "running.lock"));
  expect(start(() => process.pid)).toContain("uncertain");
  expect(text(pid())).toBe(String(dead));
});

// In a process of its own, because it is killed.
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
])("a cleanup killed %s does not hold the next one", async (_, act) => {
  expect(await inPrune(dir, act)).toBe(137);
  expect(readdirSync(dir)).not.toEqual([]);
  const begun = beginPruneRun(dir, undefined);
  if (!begun.ok) throw Error(begun.reason);
  expect(recordPruneRun(begun.value, "finished")).toBe("finished");
  expect(readdirSync(dir)).toEqual(["last.txt"]);
});
