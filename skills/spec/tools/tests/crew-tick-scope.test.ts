import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { crewTick } from "../commands/crew/tick";
import { sharedLaneProblem } from "../crew/lane-close-out";
import type { CloseOut } from "../crew/close-out";
import { parseRunFile } from "../crew/run-state";
import type { SpecState } from "../core/spec-state";
import { specLayout } from "../pr/groups";
import { readyRow, specFixture } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, crewTree, env, OWN, tickPorts } from "./crew-tick-fast";
import { heldClaim, liveSession, phaseState } from "./factories";
import { questionDoc, task } from "./record-factories";
import { publishedBranch, stubRunner } from "./stub-runner";

const AGAIN = "Crew: needs you 0 (in-flight.md) · say if wrong 0 · PR group ready no · next same phase · servers stopped none";
const crewOk = (line: string): CloseOut => ({ kind: "ok", report: line, repeat: line === AGAIN });
const question = (spec: string) => ({ ...questionDoc({ id: `q-${spec}`, about: `${spec}#1` }), spec, version: "v1" });
const OTHER = "9a8b7c6d-0000-4000-8000-000000000000";
const sessions = (...ids: string[]) => ({ ok: true as const, value: ids.map((sessionId) => liveSession({ sessionId })) });
const lanePhase = (id: string, pr: string, needs: string[] = []) => phaseState({ id, edges: { declared: true, needs, needsDeployed: [], sameFilesAs: [], pr } });
function lanes(spec: string, phases: ReturnType<typeof lanePhase>[]) {
  const state: SpecState = { spec: { name: spec, dir: `/specs/${spec}` }, hasProgress: true, phases };
  return { states: new Map([[spec, state]]), layouts: new Map([[spec, specLayout(state, { cutFrom: "c0ffee", shipAlone: [] })]]) };
}
test("a completed shared-file phase needs a clean published lane containing the recorded work", () => {
  const first = { ...lanePhase("1", "A"), done: true };
  const second = lanePhase("2", "A");
  second.edges.sameFilesAs = ["1"];
  const row = readyRow({ phase: "2", prGroup: "A", target: { workspace: "/wt" } });
  const head = "b".repeat(40), base = "c".repeat(40), recorded = "a".repeat(40);
  const world = {
    ...lanes("alpha", [first, second]), claims: [],
    joinedActivity: new Map([["alpha#1", { tickedIn: ["/wt"], wipIn: [], built: { prGroup: "A", prNotOpened: false } }]]),
    phaseTasks: () => [task({ done: true, evidence: recorded + " on origin/feat/alpha-pr-a" })],
  };
  const refs = head + "\trefs/heads/feat/alpha-pr-a\n" + base + "\trefs/heads/feat/alpha";
  const git = (output = refs, dirty = "", missing = "") => stubRunner([
    [["git", "--no-optional-locks", "status"], { stdout: dirty }],
    [["git", "branch"], { stdout: "feat/alpha-pr-a" }],
    [["git", "rev-parse"], { stdout: head }],
    [["git", "ls-remote"], { stdout: output }],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", head, base], { code: missing === head ? 1 : 0 }],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", recorded, head], { code: missing === recorded ? 1 : 0 }],
  ]);
  expect(sharedLaneProblem(row, world, git())).toBeUndefined();
  for (const runner of [git(""), git(refs, "?? notes"), git(refs.replace(head, base)), git(refs, "", head),
    git(refs, "", recorded), git(refs + "\n" + base + "\trefs/spec-claims/alpha/1")])
    expect(sharedLaneProblem(row, world, runner)).toBeTruthy();
  const claims = [heldClaim("unknown", { spec: "alpha", phase: "1", workspace: "/wt" })];
  expect(sharedLaneProblem(row, { ...world, claims }, git())).toBeTruthy();
  expect(sharedLaneProblem(row, { ...world, joinedActivity: new Map() }, git(""))).toBeUndefined();
});

const states = (spec: string, done: boolean[]): Map<string, SpecState> =>
  new Map([[spec, { spec: { name: spec, dir: `/specs/${spec}` }, hasProgress: true, phases: done.map((isDone, index) => phaseState({ id: String(index + 1), done: isDone })) }]]);

describe("crew tick --spec", () => {
  let tree: ReturnType<typeof crewTree>;
  afterEach(() => tree?.cleanup());
  const runText = (name: string) => readFileSync(join(tree.root, ".git", "spec-board", "crew", name), "utf8");

  test("works its own run-<spec>.md on its spec's ready rows and questions only, plan change first", async () => {
    tree = crewTree();
    tree.run({ spec: "alpha", workers: 2 });
    const { fake, calls } = tickPorts({ ready: [readyRow({ spec: "beta", phase: "1" }), readyRow({ spec: "alpha", phase: "2" })], questions: [question("beta"), question("alpha")], planChange: "Plan changed since this session loaded it (v2 → v3): phase 4 added" }, []);
    const lines = (await crewTick(tree.root, ["--spec", "alpha"], fastCrewDeps(tree.root, { env }), fake)).split("\n");
    expect(calls.launched).toEqual(["alpha 2"]);
    expect(lines[0]).toBe("Plan changed since this session loaded it (v2 → v3): phase 4 added");
    expect(lines.filter((line) => line.startsWith("Decide:"))).toEqual([expect.stringContaining("· alpha ·")]);
    expect(existsSync(join(tree.root, ".git", "spec-board", "crew", "run.md"))).toBe(false);
  });

  test("a display without a published plan cannot end a run", async () => {
    tree = crewTree();
    tree.run({ spec: "alpha" });
    const { fake, calls } = tickPorts({ states: states("alpha", [true, true]) }, []);
    const lines = (await crewTick(tree.root, ["--spec", "alpha"], fastCrewDeps(tree.root, { env }), fake)).split("\n");
    expect(lines.join("\n")).toContain("published plan unavailable");
    expect(parseRunFile(runText("run-alpha.md")).state).toBe("running");
    expect(calls.launched).toEqual([]);
  });

  test("the tick that closes out the last worker doesn't finish the run: its PR moment still needs it", async () => {
    tree = crewTree();
    tree.run({ spec: "alpha", launched: [{ id: "a1", title: "alpha execute 2", at: "t0" }] });
    const { fake } = tickPorts({ states: states("alpha", [true, true]) }, [agent("a1", "done")]);
    await crewTick(tree.root, ["--spec", "alpha"], fastCrewDeps(tree.root, { env, agents: fake.agents }), fake);
    expect(parseRunFile(runText("run-alpha.md")).state).toBe("running");
  });

  test.each(["working", "done"] as const)("final PR waits for all lanes and fires once when the second is %s", async state => {
    tree = crewTree();
    tree.run({ spec: "alpha", launched: ["1", "2"].map(id => ({ id, title: "alpha execute " + id, at: "t0" })) });
    const world = lanes("alpha", ["1", "2"].map(id => ({ ...lanePhase(id, "G" + id), done: true })));
    const ticked = "a".repeat(40), shared = "b".repeat(40);
    const { fake } = tickPorts({ ...world, phaseTasks: () => [task({ done: true, evidence: ticked })] }, [agent("1", "done"), agent("2", state)]);
    const gitAnswers = [...publishedBranch("feat/alpha", shared), ...["1", "2"].map(id =>
      [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/feat/alpha-pr-g" + id + "^{commit}"], { code: 1 }] as const),
      [["git", "--no-replace-objects", "merge-base", "--is-ancestor", ticked, shared], {}] as const];
    const deps = () => fastCrewDeps(tree.root, { env, agents: fake.agents, gitAnswers });
    const text = await crewTick(tree.root, ["--spec", "alpha"], deps(), fake);
    expect(text.split("PR moment: alpha final PR").length - 1).toBe(state === "done" ? 1 : 0);
    if (state === "done") {
      const resumed = await crewTick(tree.root, ["--spec", "alpha"], deps(), fake);
      expect(resumed).toContain("PR moment: alpha final PR");
      expect(resumed).not.toContain("Finished:");
    }
  });

  test("restart reconstructs independent and integration notices without a closing event", async () => {
    tree = crewTree();
    const state = { spec: { name: "alpha", dir: "/alpha" }, hasProgress: true,
      phases: ["A", "F"].map((group, i) => ({ ...lanePhase(String(i + 1), group), done: true })) };
    const layout = specLayout(state, { cutFrom: "c0ffee", shipAlone: ["F"] });
    const world = { states: new Map([["alpha", state]]), layouts: new Map([["alpha", layout]]) };
    const { fake } = tickPorts(world, [agent("s", "working")]);
    const tick = (lookup = fake.lookup) => crewTick(tree.root, ["--spec", "alpha"], fastCrewDeps(tree.root, { env }), { ...fake, lookup });
    tree.run({ spec: "alpha" });
    const first = await tick();
    expect(first).toContain("PR moment: alpha final PR");
    expect(first).toContain("PR group ready: alpha F");
    const held = await tick(() => ({ kind: "failed", reason: "PR lookup unavailable" }));
    expect(held).toContain("PR lookup unavailable");
    expect(held).not.toContain("PR moment");
    expect(held).not.toContain("PR group ready");
    tree.run({ spec: "alpha", launched: [{ id: "s", title: "alpha babysit F", at: "then" }] });
    const second = await tick();
    expect(second).toContain("PR moment: alpha final PR");
    expect(second).not.toContain("PR group ready: alpha F");
  });

  test("a spec with an open phase keeps running", async () => {
    tree = crewTree();
    tree.run({ spec: "alpha" });
    const { fake } = tickPorts({ states: states("alpha", [true, false]) }, []);
    await crewTick(tree.root, ["--spec", "alpha"], fastCrewDeps(tree.root, { env }), fake);
    expect(parseRunFile(runText("run-alpha.md")).state).toBe("running");
  });

  test("in spec-branch mode each lane gets its own worker, one at a time per lane", async () => {
    tree = crewTree();
    tree.run({ spec: "alpha", workers: 3, launched: [{ id: "a1", title: "alpha execute 1", at: "t0" }] });
    const world = lanes("alpha", [lanePhase("1", "A"), lanePhase("2", "A"), lanePhase("3", "B"), lanePhase("4", "C", ["1"])]);
    const ready = ["2", "3", "4"].map((phase) => readyRow({ spec: "alpha", phase }));
    const { fake, calls } = tickPorts({ ...world, ready }, [agent("a1", "working")]);
    await crewTick(tree.root, ["--spec", "alpha"], fastCrewDeps(tree.root, { env }), fake);
    expect(calls.launched).toEqual(["alpha 3"]);
  });

  test("bad flags are a usage line", async () => {
    tree = crewTree();
    expect(await crewTick(tree.root, ["--spec"], fastCrewDeps(tree.root, { env }))).toStartWith("usage: crew tick ");
    expect(await crewTick(tree.root, ["--now"], fastCrewDeps(tree.root, { env }))).toStartWith("usage: crew tick ");
  });
});

describe("the whole-board tick beside a spec crew", () => {
  let tree: ReturnType<typeof crewTree>;
  afterEach(() => tree?.cleanup());

  test("skips an overseen spec's ready rows, questions and relaunches, silently while its overseer lives", async () => {
    tree = crewTree();
    tree.run({ workers: 3, launched: [{ id: "a1", title: "alpha execute 3", at: "t0" }] });
    tree.run({ spec: "alpha", overseer: OTHER });
    const { fake, calls } = tickPorts({ sessions: sessions(OWN, OTHER), ready: [readyRow({ spec: "alpha", phase: "4" }), readyRow({ spec: "beta", phase: "1" })], questions: [question("alpha")] }, [agent("a1", "done")], { a1: crewOk(AGAIN) });
    const lines = (await crewTick(tree.root, [], fastCrewDeps(tree.root, { env }), fake)).split("\n");
    expect(calls.launched).toEqual(["beta 1"]);
    expect(lines.some((line) => line.startsWith("Overseen:") || line.startsWith("Question:") || line.startsWith("Decide:"))).toBe(false);
  });

  test("says once when an overseen spec's overseer is gone, and still leaves it alone", async () => {
    tree = crewTree();
    tree.run();
    tree.run({ spec: "alpha", overseer: "4efef1e3-closed", launched: [{ id: "w1", title: "alpha execute 1", at: "t0" }, { id: "w2", title: "alpha execute 2", at: "t0" }, { id: "b1", title: "alpha babysit A", at: "t0" }] });
    const { fake, calls } = tickPorts({ ready: [readyRow({ spec: "alpha", phase: "4" })] }, []);
    const lines = (await crewTick(tree.root, [], fastCrewDeps(tree.root, { env }), fake)).split("\n");
    expect(lines).toContain("Overseen: alpha (no live overseer, 2 workers)");
    expect(calls.launched).toEqual([]);
  });

  test("leaves a spec in spec-branch mode alone even with no run of its own", async () => {
    tree = crewTree();
    tree.run({ workers: 3 });
    const { fake, calls } = tickPorts({ ...lanes("alpha", [lanePhase("1", "A")]), ready: [readyRow({ spec: "alpha", phase: "1" }), readyRow({ spec: "beta", phase: "1" })] }, []);
    await crewTick(tree.root, [], fastCrewDeps(tree.root, { env }), fake);
    expect(calls.launched).toEqual(["beta 1"]);
  });

  test("a stood-down or finished spec run no longer holds its spec", async () => {
    tree = crewTree();
    tree.run();
    tree.write(".git/spec-board/crew/run-alpha.md", "---\nspec: alpha\noverseer: x\nstate: finished\n---\n");
    const { fake, calls } = tickPorts({ ready: [readyRow({ spec: "alpha", phase: "4" })] }, []);
    await crewTick(tree.root, [], fastCrewDeps(tree.root, { env }), fake);
    expect(calls.launched).toEqual(["alpha 4"]);
  });

  test("board tick isolates matching question numbers, parked relaunches and foreign owners", async () => {
    tree = crewTree();
    tree.run({ workers: 3, launched: [{ id: "a1", title: "alpha execute 1", at: "t0" }] });
    const names = ["alpha", "beta", "other", "ready", "unsafe"];
    const nodes = new Map(names.map(name => [name, specFixture(name, {
      phases: [phaseState({ id: "1" })], meta: name === "other" ? { owner: "somebody" } : {},
    }).node]));
    const questions = names.slice(0, 3).map(name => ({ ...question(name), id: "q1" }));
    questions.push({ ...question("ready"), id: "q1", answer: { by: "runner", at: "today", text: "Done" } });
    const ready = names.map(spec => readyRow({ spec, safe: spec !== "unsafe" }));
    const { fake, calls } = tickPorts({ nodes, ready, questions }, [agent("a1", "done")], { a1: crewOk(AGAIN) });
    const result = await crewTick(tree.root, [], fastCrewDeps(tree.root, { env }), fake);
    expect(calls.launched).toEqual(["ready 1"]);
    const lines = result.split("\n").filter(line => line.startsWith("Decide:"));
    expect(lines).toEqual([expect.stringContaining("q1 · alpha"), expect.stringContaining("q1 · beta")]);
  });
});
