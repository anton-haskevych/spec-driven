import { questionDoc } from "./record-factories";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewTick } from "../commands/crew/tick";
import type { CloseOut } from "../crew/close-out";
import { findCrewLine } from "../crew/crew-line";
import { newRunFile, parseRunFile, withLaunched } from "../crew/run-state";
import type { Agent } from "../sessions/agents";
import { readyRow } from "./board-factories";
import { claim, heldClaim, liveSession } from "./factories";
import { crewDeps } from "./crew-deps";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, crewTree, env, OWN, tickPorts } from "./crew-tick-fast";
import { workerReconnectChecks } from "./codex-worker-reconnect-git";
import { workerLifecycleChecks } from "./worker-lifecycle-git";
import { crewWorkerLifecycleChecks } from "./crew-worker-lifecycle-git";
import { joinedStartChecks } from "./crew-joined-start-git";
import { crewRegistryChecks } from "./crew-registry-git";
import { crewSetupChecks } from "./crew-worker-setup-git";
import { installedWorkerLab } from "./worker-installed-lab";
import { checkCrewSeed, checkWorkerSeed } from "./fixtures/codex-lifecycle/crew-setup";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { scheduledWorkerChecks } from "./crew-worker-schedule";
import { worldScheduleChecks } from "./crew-world-schedule-git";
import { crewEntryChecks } from "./crew-entry-git";
import { cannedGh } from "./stub-runner";

scheduledWorkerChecks(repoWithOrigin, isolatedRunner);
worldScheduleChecks(repoWithOrigin, isolatedRunner);
crewEntryChecks(repoWithOrigin, isolatedRunner);
workerReconnectChecks(repoWithOrigin, isolatedRunner);
workerLifecycleChecks(repoWithOrigin, isolatedRunner);
crewWorkerLifecycleChecks(repoWithOrigin, isolatedRunner, isolatedAsyncRunner);
crewRegistryChecks(repoWithOrigin, isolatedRunner);
joinedStartChecks(repoWithOrigin, isolatedRunner, isolatedAsyncRunner);
crewSetupChecks(checkCrewSeed, checkWorkerSeed, isolatedRunner, isolatedAsyncRunner);
test("installed worker lab holds one receipt across process restart and archives only that exact turn", () =>
  installedWorkerLab(isolatedRunner), 180000);
test.each(["thread/start", "turn/start"] as const)("installed worker lab holds lost %s across restart", lost =>
  installedWorkerLab(isolatedRunner, lost), 90000);

const crewOk = (line: string): CloseOut => ({ kind: "ok", report: line, crewLine: findCrewLine(line) });
const DONE = "Crew: needs you 0 (in-flight.md) · say if wrong 0 · PR group ready no · next nothing · servers stopped none";

describe("crew tick", () => {
  let tree: ReturnType<typeof crewTree>;
  let deps: ReturnType<typeof fastCrewDeps>;
  beforeEach(() => {
    tree = crewTree();
    deps = fastCrewDeps(tree.root, { env });
  });
  afterEach(() => tree.cleanup());

  test("close-out stops only the listed worker, keeps its tree and refills its slot from the board", async () => {
    const runPath = tree.run({ launched: [{ id: "a1", title: "checkout execute 1", at: "t0" }] });
    const ready = [readyRow({ spec: "checkout", phase: "2" }), readyRow({ spec: "billing", phase: "1" })];
    const { fake, calls } = tickPorts({ ready }, [agent("a1", "done"), agent("zz", "done")], { a1: crewOk(DONE), zz: crewOk(DONE) });
    const { stop: _stop, ...ports } = fake;
    const result = await crewTick(tree.root, [], deps, ports);
    expect(deps.runner.calls.filter(([tool]) => tool === "claude")).toEqual([["claude", "stop", "a1"], ["claude", "rm", "a1"]]);
    expect(deps.runner.calls.some(args => args.includes("worktree") && args.includes("remove"))).toBeFalse();
    expect(calls.launched).toEqual(["checkout 2"]);
    expect(parseRunFile(readFileSync(runPath, "utf8")).launched).toEqual([]);
    expect(readFileSync(runPath, "utf8")).toContain("checkout 1 done · close-out ok · stopped a1");
    expect(result.split("\n")).toEqual([`Closed out checkout execute 1 · a1 · ${DONE}`, "Launched: background n1 · checkout execute 2", "Tick: 1 closed out · 1 launched · 0 for you"]);
  });

  test("a babysitter holding its PR claim and a working worker are left alone; full slots launch nothing", async () => {
    tree.run({ launched: [{ id: "b1", title: "checkout babysit A", at: "t0" }, { id: "w1", title: "billing execute 2", at: "t0" }] });
    const claims = [heldClaim("live", { spec: "checkout", phase: "pr-A", sessionId: "stale-id" })];
    const { fake, calls } = tickPorts({ claims, ready: [readyRow({ spec: "other", phase: "1" })] }, [agent("b1", "done"), agent("w1", "working")]);
    expect(await crewTick(tree.root, [], deps, fake)).toBe("Tick: 0 closed out · 0 launched · 0 for you");
    expect(calls).toMatchObject({ stopped: [], launched: [] });
  });

  test("a worker's open question is the overseer's to decide; only a Gate approval is asked of the runner", async () => {
    tree.run();
    const question = { ...questionDoc({ id: "q3", about: "alpha#5", question: "Full walk or a fast one?", recommend: "full" }), spec: "alpha", version: "v1" };
    const gate = { ...questionDoc({ id: "q4", about: "alpha#6:6.2", kind: "gate", question: "Approve the email design?" }), spec: "alpha", version: "v1" };
    const { fake } = tickPorts({ questions: [question, gate] }, []);
    const [decision, approval, summary] = (await crewTick(tree.root, [], deps, fake)).split("\n");
    expect(decision).toMatch(/^Decide: q3 .*phase 5 .*recommend: full .*question answer alpha q3/);
    expect(approval).toMatch(/^Question: q4 .*task 6\.2 \(approval\).*question answer alpha q4 "<their words>"/);
    expect(summary).toContain("1 to decide · 1 approval open");
  });

  test("a newer plugin installed beside the one the crew calls is the first line", async () => {
    tree.run();
    const { fake } = tickPorts({}, []);
    const text = await crewTick(tree.root, [], deps, { ...fake, staleTools: () => "Stale tools: x" });
    expect(text.split("\n")[0]).toBe("Stale tools: x");
  });

  test("blocked sessions print what the overseer does; a failed close-out is printed, not acted on", async () => {
    tree.run({ workers: 3, launched: [{ id: "p1", title: "a execute 1", at: "t0" }, { id: "t1", title: "b execute 1", at: "t0" }, { id: "d1", title: "c execute 1", at: "t0" }] });
    const blocked: Agent = { ...agent("p1", "blocked"), waitingFor: "permission prompt" };
    const { fake, calls } = tickPorts({}, [blocked, agent("t1", "blocked"), agent("d1", "done")], { d1: { kind: "missing", missing: ["commits not on origin"] } });
    const lines = (await crewTick(tree.root, [], deps, fake)).split("\n");
    expect(lines).toEqual([
      "Needs you: a execute 1 · p1 waits on permission prompt → claude attach p1",
      'Hand off now → SendMessage "b execute 1" (t1 ended its turn on text)',
      'Close-out c execute 1 · d1: missing commits not on origin → SendMessage "c execute 1" naming it, every tick until it\'s done',
      "Tick: 0 closed out · 0 launched · 3 for you",
    ]);
    expect(calls.stopped).toEqual([]);
  });

  test("next same phase relaunches that phase, and its spec isn't picked twice", async () => {
    tree.run({ workers: 2, launched: [{ id: "a1", title: "checkout execute 3", at: "t0" }] });
    const again = DONE.replace("next nothing", "next same phase");
    const { fake, calls } = tickPorts({ ready: [readyRow({ spec: "checkout", phase: "4" }), readyRow({ spec: "billing", phase: "1" })] }, [agent("a1", "done")], { a1: crewOk(again) });
    await crewTick(tree.root, [], deps, fake);
    expect(calls.launched).toEqual(["checkout 3", "billing 1"]);
  });

  test("--no-launch closes out but starts nothing, and holds a relaunch for the stood-down list", async () => {
    tree.run({ workers: 2, launched: [{ id: "a1", title: "checkout execute 3", at: "t0" }] });
    const again = DONE.replace("next nothing", "next same phase");
    const { fake, calls } = tickPorts({ ready: [readyRow({ spec: "billing", phase: "1" })] }, [agent("a1", "done")], { a1: crewOk(again) });
    const lines = (await crewTick(tree.root, ["--no-launch"], deps, fake)).split("\n");
    expect(calls).toMatchObject({ stopped: ["a1"], launched: [] });
    expect(lines.slice(1)).toEqual(["Relaunch held (pausing): checkout 3", "Tick: 1 closed out · 0 launched · 1 for you"]);
  });

  test("refills only with the runner's specs and specs nobody owns", async () => {
    tree.run({ workers: 2 });
    const ready = [readyRow({ spec: "cross-studio", phase: "1a", owner: "taras" }), readyRow({ spec: "checkout", phase: "2", owner: "anton" }), readyRow({ spec: "billing", phase: "1" })];
    const { fake, calls } = tickPorts({ ready }, []);
    await crewTick(tree.root, [], deps, fake);
    expect(calls.launched).toEqual(["checkout 2", "billing 1"]);
  });

  test("a run with no runner still closes out, but launches nothing and says why", async () => {
    const runPath = tree.run({ workers: 2, launched: [{ id: "a1", title: "checkout execute 3", at: "t0" }] });
    writeFileSync(runPath, readFileSync(runPath, "utf8").replace("runner: anton-haskevych\n", ""));
    const again = DONE.replace("next nothing", "next same phase");
    const { fake, calls } = tickPorts({ ready: [readyRow({ spec: "billing", phase: "1" })] }, [agent("a1", "done")], { a1: crewOk(again) });
    const lines = (await crewTick(tree.root, [], deps, fake)).split("\n");
    expect(calls).toMatchObject({ stopped: ["a1"], launched: [] });
    expect(lines.slice(1)).toEqual([
      "crew tick: can't tell who runs this crew; run crew start again. Launching nothing",
      "Relaunch held (no runner): checkout 3",
      "Tick: 1 closed out · 0 launched · 2 for you",
    ]);
  });

  test("another live overseer leaves the run untouched", async () => {
    const other = "9a8b7c6d-0000-4000-8000-000000000000";
    const runPath = tree.run({ overseer: other, launched: [{ id: "a1", title: "checkout execute 1", at: "t0" }] });
    const before = readFileSync(runPath);
    const { fake, calls } = tickPorts({ sessions: { ok: true, value: [liveSession({ sessionId: other, name: "repo oversee-crew" })] } }, [agent("a1", "done")], { a1: crewOk(DONE) });
    expect(await crewTick(tree.root, [], deps, fake)).toContain(other);
    expect(readFileSync(runPath)).toEqual(before);
    expect(calls).toMatchObject({ stopped: [], launched: [] });
  });

  test("taking over writes this session's id", async () => {
    const runPath = tree.run({ overseer: "4efef1e3-closed" });
    const { fake } = tickPorts({}, []);
    expect(await crewTick(tree.root, [], deps, fake)).toStartWith("Overseer: taking over from 4efef1e3-closed (closed)");
    expect(parseRunFile(readFileSync(runPath, "utf8")).overseer).toBe(OWN);
  });

  test("an unreadable roster acts on nothing and writes nothing", async () => {
    const runPath = tree.run({ launched: [{ id: "a1", title: "checkout execute 1", at: "t0" }] });
    const before = readFileSync(runPath, "utf8");
    const { fake, calls } = tickPorts({}, []);
    const result = await crewTick(tree.root, [], deps, { ...fake, agents: () => ({ ok: false, reason: "claude agents failed: down" }) });
    expect(result).toBe("crew tick: claude agents failed: down");
    expect(readFileSync(runPath, "utf8")).toBe(before);
    expect(calls.stopped).toEqual([]);
  });
});

describe("crew tick with origin claims", () => {
  let repo: TestRepo;
  afterEach(() => repo?.cleanup());

  test("a bad origin claim alongside a valid reservation stops close-out and scheduling until repaired", async () => {
    repo = repoWithOrigin("crew-tick-");
    const runPath = join(repo.dir, ".git/spec-board/crew/run.md");
    const run = newRunFile({ overseer: OWN, runner: "anton-haskevych", started: "2026-10-12T20:00:00-07:00", caps: { workers: 2, babysitters: 1 } });
    repo.write(".git/spec-board/crew/run.md", withLaunched(run, [{ id: "a1", title: "checkout execute 1", at: "t0" }]));
    for (const spec of ["reserved", "available"]) {
      const root = `docs/specs/${spec}`;
      repo.write(root + "/reviews/plan.md", "Reviewed");
      repo.write(root + "/CLAUDE.md", "---\nstatus: active\n---\n");
      repo.write(root + "/progress.md", "- [ ] Phase 1 — Draft → `phases/phase-1.md`\n");
      repo.write(root + "/phases/phase-1.md", "---\nneeds: []\n---\n- [ ] draft\n");
    }
    repo.commitAll("Two ready phases before claims");
    repo.git("push", "-q", "origin", "main");
    const claudeHome = join(repo.root, "empty-home");
    mkdirSync(join(claudeHome, "sessions"), { recursive: true });
    const asyncRunner = cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]);
    const deps = crewDeps({ env, asyncRunner, claudeHome });
    const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
    const publish = (spec: string, fields: Record<string, unknown>) => {
      const data = { ...claim({ spec, phase: "1" }), holder: { user: "Robin", host: "desktop" }, ...fields };
      const sha = origin("commit-tree", origin("rev-parse", "main^{tree}"), "-m", JSON.stringify(data));
      origin("update-ref", "refs/spec-claims/" + spec + "/1", sha);
    };
    publish("reserved", {});
    const before = readFileSync(runPath, "utf8");
    const { fake, calls } = tickPorts({}, [agent("a1", "done")], { a1: crewOk(DONE) });
    const { world: _world, ...overrides } = fake;
    const qualified = { schemaVersion: 1, ref: { source: { runtime: "codex", key: "other" }, id: "same" }, sessionId: "same" };
    for (const fields of [{ phase: "2" }, qualified]) {
      publish("unrelated", fields);
      const result = await crewTick(repo.dir, [], deps, overrides);
      expect(calls).toMatchObject({ stopped: [], launched: [] });
      expect(result).toStartWith("crew tick: cannot verify origin claims");
      expect(readFileSync(runPath, "utf8")).toBe(before);
    }
    origin("update-ref", "-d", "refs/spec-claims/unrelated/1");
    await crewTick(repo.dir, [], deps, overrides);
    expect(calls).toMatchObject({ stopped: ["a1"], launched: ["available 1"] });
  }, 20_000);
});
