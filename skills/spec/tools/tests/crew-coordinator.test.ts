import { monitorHealth } from "../crew/monitor-status";
import { coordinate } from "../crew/coordinator";
import { withControl } from "../commands/crew/controller";
import { readIfPresent } from "../claims/atomic-file";
import { newRunFile, withState, transferOwner } from "../crew/run-state";
import { slotStore } from "../crew/slot-store";
import { issueGrant, storedGrant, pauseIdentity } from "../crew/run-authority";
import { enrolled } from "./machine-fixture";
import { expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createTree } from "./tree";
import { liveMonitor, ensureCoordinator, confirmedCoordinator, sendRecheck, serveCoordinator, type Hint } from "../crew/coordinator-process";
import { inspectCandidate } from "../runtime/codex/candidate";
import { unwrap } from "./crew-tick-fixture";

test("concurrent launchers accept only the confirmed instance of the current package", async () => {
  const tree = createTree("cc-");
  const home = realpathSync(tree.root);
  const dir = join(home, ".spec-driven", "crew");
  const assets = unwrap(inspectCandidate(join(import.meta.dir, "../../../..")));
  try {
    const start = () => ensureCoordinator(dir, assets, { HOME: home, PATH: process.env.PATH });
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const abandoned = Bun.spawnSync([process.execPath, "-e", `
      const server = require("node:net").createServer();
      server.listen(${JSON.stringify(join(dir, "c.sock"))}, () => process.kill(process.pid, "SIGKILL"));`]);
    expect(abandoned.signalCode).toBe("SIGKILL");
    expect(existsSync(join(dir, "c.sock"))).toBeTrue();
    const replies = await Promise.all([start(), start()]);
    const winner = replies.find(Boolean);
    expect(winner).toBeDefined();
    expect(replies.every(answer => !answer || answer.nonce === winner!.nonce)).toBeTrue();
    expect(await start()).toEqual(winner);
    const file = join(dir, "coordinator.json");
    const saved = readFileSync(file, "utf8");
    expect(await ensureCoordinator(dir, assets, { HOME: home, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/other" })).toBeUndefined();
    expect(await confirmedCoordinator(dir, { ...assets, revision: "other" })).toBeUndefined();
    expect(readFileSync(file, "utf8")).toBe(saved);
    expect(existsSync(join(dir, "c.sock"))).toBeTrue();
    expect(await ensureCoordinator(dir, { ...assets, revision: "other" }, { HOME: home })).toBeUndefined();
    process.kill(winner!.pid, "SIGKILL");
    let replacement;
    const deadline = performance.now() + 12000;
    while (!replacement && performance.now() < deadline) {
      await Bun.sleep(40);
      const current = await confirmedCoordinator(dir, assets);
      if (current && current.nonce !== winner!.nonce) replacement = current;
    }
    expect(replacement?.pid).toBeGreaterThan(1);
    expect(await start()).toEqual(replacement);
    while ((existsSync(file) || existsSync(join(dir, "c.sock"))) && performance.now() < deadline) await Bun.sleep(25);
    expect(existsSync(file)).toBeFalse();
    expect(existsSync(join(dir, "c.sock"))).toBeFalse();
    writeFileSync(file, JSON.stringify({ ...winner, pid: process.pid, started: "Thu Jan  1 00:00:00 1970" }));
    const resumed = await start();
    expect(resumed).toMatchObject({ recovered: true });
    expect(resumed?.nonce).not.toBe(winner?.nonce);
    while (existsSync(file) && performance.now() < deadline) await Bun.sleep(25);
    expect(existsSync(file)).toBeFalse();
  } finally { tree.cleanup(); }
}, 18000);

test("a blocked repository does not delay the next enrolled run or start a second copy of itself", async () => {
  const tree = createTree();
  const first = Promise.withResolvers<void>();
  let received = false;
  const calls: string[] = [];
  let live = true;
  try {
    const root = realpathSync(tree.root);
    const repositories = ["a", "b"].map(name => join(root, name));
    for (const repository of repositories) mkdirSync(repository);
    const index = enrolled(root, repositories);
    const revision = "sha256:" + "a".repeat(64);
    const paths = repositories.map((repository, i) => join(repository, "spec-board/crew", i ? "run.md" : "run-alpha.md"));
    for (const [i, repository] of repositories.entries()) {
      const path = paths[i]!;
      mkdirSync(dirname(path), { recursive: true });
      const store = { path, read: () => readIfPresent(path), write: (text: string) => writeFileSync(path, text) };
      const text = newRunFile({ spec: i ? undefined : "alpha", overseer: "owner", runner: "runner", started: "then",
        caps: { workers: 3, babysitters: 2 } });
      const binding = { repository, checkout: repository, machine: index.machine, epoch: index.epoch,
        revision, runtime: "claude" as const, generation: "a".repeat(64) };
      const run = issueGrant(transferOwner(text, "owner", index.machine)!, binding);
      await withControl(store, undefined, undefined, () => store.write(run));
    }
    const waiting = paths[1]!;
    const text = readFileSync(waiting, "utf8");
    const grant = storedGrant(text)!;
    const queue = slotStore(index, () => true);
    const demand = { run: "run.md", repository: repositories[1]!, controller: pauseIdentity(text),
      generation: grant.binding.generation, grant: grant.id, key: "start", target: '["execute","next","1"]' };
    queue.advance(0, () => true, demand);
    const deadline = performance.now() + 4000;
    const task = coordinate(root, revision, () => live && performance.now() < deadline, async target => {
      calls.push(target.path);
      if (target.path.startsWith(repositories[0]! + "/")) await first.promise;
      else if (calls.length === 2) {
        // No socket listener. The opening occurs while the initial sample is running.
        queue.advance(1, () => true, demand);
      } else if (target.trigger === "capacity") { received = true; first.resolve(); live = false; }
    });
    try {
      while (!received && performance.now() < deadline) await Bun.sleep(25);
      expect(received).toBeTrue();
      expect(calls).toEqual([...paths, waiting]);
    } finally { live = false; first.resolve(); await task; }
  } finally { tree.cleanup(); }
});

test.each(["paused", "transferred", "finished"])("one pending recheck survives a busy pass until %s", async state => {
  const tree = createTree();
  const root = realpathSync(tree.root);
  const repo = join(root, "repo");
  mkdirSync(repo);
  const index = enrolled(root, [repo]);
  const path = join(repo, "spec-board/crew/run-alpha.md");
  mkdirSync(dirname(path), { recursive: true });
  const store = { path, read: () => readIfPresent(path), write: (text: string) => writeFileSync(path, text) };
  const text = newRunFile({ spec: "alpha", overseer: "owner", runner: "runner", started: "then", caps: { workers: 3, babysitters: 2 } });
  const revision = "sha256:" + "a".repeat(64);
  const binding = { repository: repo, checkout: repo, machine: index.machine, epoch: index.epoch,
    revision, runtime: "claude" as const, generation: "a".repeat(64) };
  const run = issueGrant(transferOwner(text, "owner", index.machine)!, binding);
  await withControl(store, undefined, undefined, () => store.write(run));
  const until = performance.now() + 3500;
  let closed = 0;
  let passes = 0;
  let overlapping = false;
  let inFlight = false;
  let notify = () => {};
  try {
    await coordinate(root, revision, () => !closed && performance.now() < until, async check => {
      if (!passes) expect(check).toMatchObject({ local: true, remote: true, trigger: "worker" });
      overlapping ||= inFlight;
      passes++;
      if (passes === 1) {
        inFlight = true;
        notify(); notify(); notify();
        await Bun.sleep(550);
        inFlight = false;
      } else {
        const next = state === "transferred" ? transferOwner(run, "other", index.machine)! : withState(run, state);
        await withControl(store, run, undefined, () => store.write(next));
        notify();
      }
    }, { subscribe(_target, hint) { notify = () => hint("worker"); notify(); return { dispose() { closed++; } }; } });
    expect(overlapping).toBeFalse();
    expect([passes, closed]).toEqual([2, 1]);
  } finally { tree.cleanup(); }
});

test("the private socket accepts only scoped recheck requests after confirmation", async () => {
  const tree = createTree("socket-");
  const dir = realpathSync(tree.root);
  const grant = crypto.randomUUID();
  const messages: Hint[] = [];
  const done = Promise.withResolvers<void>();
  const listening = Promise.withResolvers<void>();
  const pkg = { root: dir, revision: "sha256:" + "e".repeat(64) };
  const health = monitorHealth();
  health.record({ sources: { worker: false, remote: true } }, 1000);
  health.record({ sources: { local: true } }, 2000);
  const serving = serveCoordinator(dir, pkg, crypto.randomUUID(), async (_, listen) => {
    listen(hint => messages.push(hint), id => id === grant ? health.line(3000, 4000, 5000, false) : undefined);
    listening.resolve();
    await done.promise;
  });
  try {
    const hint: Hint = { grant, kind: "capacity" };
    const until = performance.now() + 1000;
    while (!existsSync(join(dir, "c.sock")) && performance.now() < until) await Bun.sleep(10);
    const reply = await sendRecheck(dir, hint);
    expect(JSON.parse(reply).pid).toBe(process.pid);
    writeFileSync(join(dir, "coordinator.json"), reply);
    await listening.promise;
    const status = await liveMonitor(dir, pkg, grant);
    expect(status).toContain("unavailable worker");
    expect(status).toContain("remote 2s ago");
    expect(status).toContain("next check in 1s local, 2s remote");
    expect(await liveMonitor(dir, pkg, crypto.randomUUID())).toBeFalsy();
    const extra = { ...hint, command: "launch" };
    await sendRecheck(dir, extra);
    await sendRecheck(dir, { ...hint, grant: "wrong" });
    await sendRecheck(dir, hint);
    expect(messages).toEqual([hint]);
  } finally { done.resolve(); await serving; tree.cleanup(); }
});
