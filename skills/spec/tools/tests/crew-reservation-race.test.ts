import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { participant } from "../crew/machine-participants";
import { crewTick } from "../commands/crew/tick";
import { agent, env, OWN, tickPorts } from "./crew-tick-fast";
import { withControl } from "../crew/controller";
import { runFileStore } from "../crew/deps";
import { unwrap } from "./crew-tick-fixture";
import { crewLaunch } from "../commands/crew/launch";
import { newRunFile, withLaunched } from "../crew/run-state";
import { betweenWrites } from "../workspaces/admission";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { fastCrewDeps } from "./crew-fake-deps";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-reservation-race-"); });
afterEach(() => { setSystemTime(); tree.cleanup(); });

test("a lost babysitter dispatch occupies its own cap across manual retries", async () => {
  tree.write(".git/spec-board/crew/run.md", newRunFile({ overseer: "o1", runner: "anton", started: "then",
    caps: { workers: 2, babysitters: 1 } }));
  const deps = fastCrewDeps(tree.root, { env: { CLAUDE_CODE_SESSION_ID: "o1" }, claude: [[["claude", "--bg"], { code: 124, stderr: "timed out after 60000 ms" }]] });
  const placed: string[] = [];
  const launch = (group: string) => crewLaunch(tree.root, ["babysit", "alpha", group, "hold"], deps, async () => {
    placed.push(group);
    return { ok: true, value: { kind: "found", path: join(tree.root, group), branch: "feat/alpha-pr-" + group } };
  });
  expect(await launch("A")).toContain("unconfirmed");
  expect(await launch("B")).toContain("crew capacity reached");
  expect(placed).toEqual(["A"]);
});

test("the background babysitter closes and stops only the assigned job", async () => {
  tree.write(".git/spec-board/crew/run.md", newRunFile({ overseer: OWN, runner: "anton", started: "then",
    caps: { workers: 1, babysitters: 1 } }));
  const deps = fastCrewDeps(tree.root, { env, claude: [[["claude", "--bg"], { stdout: "backgrounded · j1 · alpha babysit A" }]] });
  const cwd = join(tree.root, "review");
  const place = async () => ({ ok: true as const, value: { kind: "found" as const, path: cwd, branch: "feat/alpha-pr-a" } });
  const launch = (id: string) => crewLaunch(tree.root, ["babysit", "alpha", id, "hold"], deps, place);
  expect(await launch("A")).toContain("Launched:");
  expect(await launch("B")).toContain("crew capacity reached");
  const job = agent("j1", "done", "alpha babysit A");
  const { fake, calls } = tickPorts({}, [job]);
  deps.agents = fake.agents;
  expect(await crewTick(tree.root, ["--no-launch"], deps, fake)).toContain("1 closed out");
  expect(calls.stopped).toEqual([]);
  expect(participant(realpathSync(join(tree.root, ".git")))?.workers).toEqual([]);
});

// A launch's own reservation wakes a pass. That pass holds the run through its board read.
async function launchDuringPass(heldSeconds: number) {
  tree.write(".git/spec-board/crew/run.md", newRunFile({ overseer: OWN, runner: "anton", started: "then",
    caps: { workers: 1, babysitters: 1 } }));
  const deps = fastCrewDeps(tree.root, { env, claude: [[["claude", "--bg"], { stdout: "backgrounded · j1 · alpha babysit A" }]] });
  const { fake } = tickPorts({}, []);
  const reading = Promise.withResolvers<void>();
  const boardRead = Promise.withResolvers<void>();
  const command = (name: string, run: () => Promise<string>) => dispatchLegacy(tree.root, ["crew", name], deps.runner, run, { refusal: "none" });
  let pass = Promise.resolve("");
  const waiting = Promise.withResolvers<void>();
  const launch = command("launch", () => crewLaunch(tree.root, ["babysit", "alpha", "A", "hold"], deps, async () => {
    pass = command("tick", () => crewTick(tree.root, ["--no-launch"], deps, { ...fake, world: async spec => {
      reading.resolve();
      await betweenWrites(() => boardRead.promise);
      return fake.world(spec);
    } }));
    await reading.promise;
    waiting.resolve();
    return { ok: true, value: { kind: "found", path: join(tree.root, "review"), branch: "feat/alpha-pr-a" } };
  }));
  await waiting.promise;
  await Bun.sleep(50);
  setSystemTime(Date.now() + heldSeconds * 1000);
  // Longer than the slowest retry, so the launch sees the later clock while the pass still holds the run.
  await Bun.sleep(400);
  boardRead.resolve();
  return { launched: await launch, ticked: await pass, sent: deps.runner.calls.filter(argv => argv[1] === "--bg").length };
}

test("a launch waits for the pass that its own reservation woke", async () => {
  const { launched, ticked, sent } = await launchDuringPass(10);
  expect(launched).toContain("Launched:");
  expect(ticked).not.toContain("changed");
  expect(sent).toBe(1);
});

test("a launch that outwaits its bound names the holder and keeps no slot", async () => {
  const { launched, sent } = await launchDuringPass(120);
  expect(launched).toContain("process " + process.pid);
  expect(launched).not.toContain("changed");
  expect(sent).toBe(0);
  expect(participant(realpathSync(join(tree.root, ".git")))?.workers).toEqual([]);
});

test("a pass waits for a launch step and acts on what it wrote", async () => {
  const path = tree.write(".git/spec-board/crew/run.md", newRunFile({ overseer: OWN, runner: "anton", started: "then",
    caps: { workers: 1, babysitters: 1 } }));
  const deps = fastCrewDeps(tree.root, { env, agents: () => ({ ok: true, value: [{ ...agent("j1", "blocked", "alpha babysit A"), waitingFor: "input needed" }] }) });
  const store = unwrap(runFileStore(tree.root, deps.runner));
  const { fake } = tickPorts({}, []);
  const step = Promise.withResolvers<void>();
  const launching = withControl(store, store.read(), undefined, async () => {
    await step.promise;
    writeFileSync(path, withLaunched(readFileSync(path, "utf8"), [{ id: "j1", title: "alpha babysit A", at: "t0" }]));
  });
  const pass = crewTick(tree.root, ["--no-launch"], deps, fake);
  await Bun.sleep(30);
  step.resolve();
  await launching;
  expect(await pass).toContain("Needs you: alpha babysit A");
});
