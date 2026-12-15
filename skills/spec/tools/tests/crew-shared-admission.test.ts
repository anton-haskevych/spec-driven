import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewLaunch } from "../commands/crew/launch";
import { crewTick } from "../commands/crew/tick";
import { findCrewLine } from "../crew/crew-line";
import type { CrewDeps } from "../crew/deps";
import { participant } from "../crew/machine-participants";
import { newRunFile } from "../crew/run-state";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { installedCrewRegistry, type InstalledMachine } from "./support/runtime/codex/crew-registry";
import { observeInstalledCrewWorker, runInstalledCrewWorker } from "./support/runtime/codex/crew-worker";
import { dispatchLegacy } from "../runtime/legacy-writer";
import { capacityFixture } from "./crew-capacity-fixture";
import { candidate, recordDelegation } from "./crew-delegation-fixture";
import { fastCrewDeps } from "./crew-fake-deps";
import { lease } from "./crew-registry-fixture";
import { agent, env, OWN, tickPorts } from "./crew-tick-fast";
import { offer, unwrap } from "./crew-tick-fixture";
import { installedFixture } from "./installed-worker-fixture";
import { commonRunner, enrolled } from "./machine-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let registry: ReturnType<typeof capacityFixture>;
let root: string;
beforeEach(() => {
  tree = createTree("shared-admission-");
  root = realpathSync(tree.root);
  registry = capacityFixture(tree);
});
afterEach(() => { tree.cleanup(); expect(registry.attempts).toEqual([]); });

function quiet(count: number) {
  const workers = Array.from({ length: count }, (_, i) => ({ state: "outcome-unknown",
    reservation: { ...offer("beta", String(i + 1)).request, source: LOCAL_CODEX, cwd: registry.other,
      repository: registry.foreign, run: "beta", generation: "old", launchKey: "quiet-" + i, slot: i + 1 } }));
  tree.write("other/.git/spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers }));
}

async function managed() {
  const f = candidate(tree, registry);
  const machine: InstalledMachine = {
    cwd: registry.cwd, native: registry.native, runner: registry.runner, directory: root,
    observation: registry.port, delegation: recordDelegation(f),
  };
  const authority = unwrap(await installedCrewRegistry(f.request, undefined, machine));
  Object.assign(f.authority, authority);
  const expected = unwrap(await authority.read("initial", lease)).controllers[0]!;
  f.ctx.generation = expected.generation;
  await f.approve();
  const installed = installedFixture(f);
  const read = { machine, read: installed.read };
  return { f, machine, expected, installed, start: () => runInstalledCrewWorker(f.request, read),
    restart: () => observeInstalledCrewWorker(f.request, undefined, read) };
}

function manual() {
  const cwd = join(root, "manual");
  const common = join(cwd, ".git");
  const path = tree.write("manual/.git/spec-board/crew/run.md", newRunFile({
    runner: "anton", started: "then", overseer: OWN, caps: { workers: 2, babysitters: 1 },
  }));
  const { configured, repositories } = enrolled(root, [registry.common]);
  registry.state.repositories.push({ repository: common, claims: [], registrations: [], launches: [], jobs: [] });
  const calls = { placements: 0, sends: 0 };
  const machine: CrewDeps["machine"] = {
    host: "mac", directory: () => root,
    enrollment: { scope: { configured, repositories: [...repositories, common], machine: "mac" }, verify: () => "reconciled" },
    async observe(index, sample) {
      expect(existsSync(join(root, "crew-capacity.lock"))).toBeTrue();
      expect(existsSync(join(common, "spec-board/workspace.lock"))).toBeTrue();
      const inventory = { sample, complete: true, machine: index.machine, repositories: registry.state.repositories };
      return { ok: true, value: { coverage: registry.live.snapshot.coverage, inventory, jobs: [] } };
    },
  };
  const deps = fastCrewDeps(cwd, { env, machine });
  const git = deps.runner.run;

  deps.runner.run = (args, options) => {
    if (args[0] === "git") return options?.cwd?.endsWith("/.git")
      ? commonRunner.run(args, options) : git(args, options);
    if (args[0] !== "claude" || args[1] !== "--bg") throw Error("unexpected boundary");
    calls.sends++;
    return { code: 0, stdout: "backgrounded · j1 · gamma execute 3", stderr: "" };
  };
  const place = async () => {
    calls.placements++;
    expect(existsSync(join(root, "crew-capacity.lock"))).toBeFalse();
    expect(participant(common)?.workers).toMatchObject([{ state: "starting" }]);
    return { ok: true as const, value: { kind: "found" as const, path: join(root, "gamma"), branch: "feat/gamma" } };
  };
  const args = ["launch", "execute", "gamma", "3"];
  const launch = () => dispatchLegacy(cwd, ["crew", ...args], deps.runner, () => crewLaunch(cwd, args.slice(1), deps, deps.place ?? place));
  return { deps, machine, cwd, common, launch, place, calls, path };
}

test("two launchers race for the sixth slot, and retry after unlock sees the winner", async () => {
  quiet(5);
  const c = await managed();
  const m = manual();
  const gate = Promise.withResolvers<void>();
  const placed = Promise.withResolvers<void>();
  m.deps.place = async () => { const result = await m.place(); placed.resolve(); await gate.promise; return result; };
  const started = m.launch();
  try {
    const loser = c.start();
    await Promise.race([placed.promise, started.then(value => { throw Error(value); })]);
    expect((await loser).ok).toBeFalse();
    const fresh = unwrap(await c.f.authority.read("while-placing", lease));
    expect(fresh.otherRepositoryReservations).toHaveLength(6);
    expect((await c.start()).ok).toBeFalse();
    expect(c.installed.events.sends).toBe(0);
  } finally { gate.resolve(); }
  expect(await started).toContain("Launched: background j1");
  expect(m.calls).toEqual({ placements: 1, sends: 1 });
  expect((await c.start()).ok).toBeFalse();
  expect(participant(m.common)?.workers).toMatchObject([{ state: "outcome-unknown", backgroundId: "j1" }]);
  expect(participant(registry.foreign)?.workers).toHaveLength(5);
  expect(participant(registry.common)?.workers).toEqual([]);
});

test("a registered worker survives new membership and foreign work without a second send", async () => {
  quiet(4);
  const c = await managed();
  const first = await c.start();
  if (!first.ok || first.value.kind !== "wait") throw Error("missing worker");
  const { handle } = first.value.worker;
  const m = manual();
  expect(await m.launch()).toContain("Launched: background j1");
  const row = runtimeSession(handle.session, { cwd: handle.reservation.cwd, status: "busy" });
  registry.live.snapshot.sessions = c.f.sample.inputs.snapshot.sessions = [registry.row, row];
  const current = unwrap(await c.f.authority.read("growth", lease));
  expect(current.controllers[0]).toEqual(c.expected);
  expect(current.otherRepositoryReservations).toHaveLength(5);
  expect(await c.restart()).toMatchObject({ value: { kind: "wait", worker: { handle } } });
  expect(c.installed.events.sends).toBe(1);
  expect(await m.launch()).not.toContain("Launched:");
  expect(m.calls.placements).toBe(1);
  registry.state.repositories.pop();
  expect((await c.restart()).ok).toBeFalse();
  expect(c.installed.events.sends).toBe(1);
});

test("omission from both supplied lists cannot erase a quiet participant", async () => {
  quiet(6);
  registry.port.expected.repositories = [registry.common];
  registry.state.repositories.pop();
  const machine = { cwd: registry.cwd, native: registry.native, runner: registry.runner, directory: root, observation: registry.port };
  const request = { spec: "alpha", action: "resume" } as const;
  const authority = unwrap(await installedCrewRegistry(request, undefined, machine));
  expect((await authority.read("omitted", lease)).ok).toBeFalse();
  renameSync(registry.foreign, registry.foreign + "-moved");
  expect((await installedCrewRegistry(request, undefined, machine)).ok).toBeFalse();
  expect(registry.samples).toEqual(["omitted"]);
});

test("a real tick relaunch cannot use a slot now held by a quiet repository", async () => {
  quiet(6);
  const m = manual();
  const before = readFileSync(m.path, "utf8");
  writeFileSync(m.path, before.replace("## Launched", "## Launched\n- old · gamma execute 3 · then"));
  const report = "Crew: needs you 0 · say if wrong 0 · PR group ready no · next same phase · servers stopped none";
  const { fake } = tickPorts({}, [agent("old", "done", "gamma execute 3")],
    { old: { kind: "ok", report, crewLine: findCrewLine(report) } });
  const { launch, ...external } = fake;
  m.deps.place = m.place;
  const result = await crewTick(m.cwd, [], m.deps, external);
  expect(result).toContain("gamma 3 not launched: launch: 6 of 6");
  expect(m.calls).toEqual({ placements: 0, sends: 0 });
});

test("a lost background reply keeps its launch key and prevents retry after checkout placement", async () => {
  const m = manual();
  const run = m.deps.runner.run;
  m.deps.runner.run = (argv, options) => {
    const result = run(argv, options);
    return argv[0] === "git" ? result : { ...result, stdout: "" };
  };
  expect(await m.launch()).toContain("printed no session id");
  const before = participant(m.common)?.workers;
  expect(before).toMatchObject([{ state: "outcome-unknown", reservation: { cwd: join(root, "gamma") } }]);
  expect(await m.launch()).toContain("already reserved");
  expect(participant(m.common)?.workers).toEqual(before);
  expect(m.calls).toEqual({ sends: 1, placements: 1 });
});

test.each(["placement", "dispatch"])("run changed during %s preserves the original reservation and replacement run", async stage => {
  const m = manual();
  const next = readFileSync(m.path, "utf8").replace("started: then", "started: later");
  if (stage === "placement") m.deps.place = async () => { writeFileSync(m.path, next); return m.place(); };
  const run = m.deps.runner.run;
  m.deps.runner.run = (args, options) => {
    if (args[1] === "--bg") writeFileSync(m.path, next);
    return run(args, options);
  };
  expect(await m.launch()).toContain("reconcile");
  expect(readFileSync(m.path, "utf8")).toBe(next);
  expect(participant(m.common)?.workers).toHaveLength(1);
  expect(m.calls.sends).toBe(stage === "placement" ? 0 : 1);
});

test("unavailable participating host stops manual launch before placement", async () => {
  const m = manual();
  registry.live.snapshot.coverage = registry.live.snapshot.coverage.map(({ source }) =>
    source.runtime === "codex" ? { source, state: "unavailable", reason: "offline" } : { source, state: "complete" });
  expect(await m.launch()).toContain("unverified");
  expect(m.calls).toEqual({ placements: 0, sends: 0 });
});

test("successful close-out releases exactly the recorded job before the same phase is reserved again", async () => {
  const m = manual();
  expect(await m.launch()).toContain("Launched:");
  const first = participant(m.common)?.workers[0];
  const report = "Crew: needs you 0 · say if wrong 0 · PR group ready no · next same phase · servers stopped none";
  const { fake } = tickPorts({}, [{ ...agent("j1", "done", "gamma execute 3"), cwd: join(root, "gamma") }],
    { j1: { kind: "ok", report, crewLine: findCrewLine(report) } });
  const { launch, ...external } = fake;
  m.deps.place = m.place;
  expect(await crewTick(m.cwd, [], m.deps, external)).toContain("1 closed out · 1 launched");
  expect(participant(m.common)?.workers).toHaveLength(1);
  expect(participant(m.common)?.workers[0]).not.toEqual(first);
  expect(m.calls.sends).toBe(2);
});

test("a sixth managed start leaves no manual slot after the machine lock has been released", async () => {
  quiet(5);
  const c = await managed();
  expect(await c.start()).toMatchObject({ ok: true, value: { kind: "wait" } });
  expect(c.installed.events.sends).toBe(1);
  const m = manual();
  expect(await m.launch()).toContain("6 of 6");
  expect(m.calls).toEqual({ placements: 0, sends: 0 });
  expect(participant(m.common)?.workers).toEqual([]);
});

test("a stable registered tip cannot approve a different joined board snapshot", async () => {
  const f = candidate(tree, registry);
  const read = f.authority.read;
  f.authority.read = async (...args) => {
    const result = await read(...args);
    if (result.ok) result.value.registry.tip = "b".repeat(40);
    return result;
  };
  expect((await f.pass()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
});
