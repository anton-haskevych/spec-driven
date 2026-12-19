import { crewTick } from "../commands/crew/tick";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { crewLaunch } from "../commands/crew/launch";
import { phaseInFlightFile } from "../core/in-flight";
import { readReservations } from "../crew/machine-participants";
import { crewStart } from "../commands/crew/overseer";
import { newRunFile } from "../crew/run-state";
import { boardInputs, readyRow, specFixture } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { env, OWN, tickPorts } from "./crew-tick-fast";
import { phaseState } from "./factories";
import { createTree, type Tree } from "./tree";
import { planSourceOf } from "../plan/read-plans";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";

let tree: Tree;
beforeEach(() => { tree = createTree("targets-"); });
afterEach(() => tree.cleanup());

function target(dispatch = { stdout: "backgrounded · abc · alpha execute 1", code: 0 }) {
  const root = realpathSync(tree.root);
  const branch = "feat/alpha";
  const path = join(root, "lane");
  const phase = phaseState();
  phase.edges.declared = true;
  const spec = specFixture("alpha", { phases: [phase] });
  const board = boardInputs([spec], { sessions: { ok: true, value: [] } });
  const run = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } });
  const seed = (extra = "") => tree.write(".git/spec-board/crew/run.md", run.replace("## Questions", "").replace("## Stood down", "") + extra);
  seed();
  const deps = fastCrewDeps(root, { env, observeBoard: async () => ({ ok: true, value: board }),
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
    claude: [[["claude", "--bg"], dispatch]] });
  const calls = { placed: 0 };
  const launch = (note = "resume", place = () => {}) => crewLaunch(root, ["execute", "alpha", "1", "--note", note], deps,
    async () => {
      calls.placed++;
      place();
      return { ok: true, value: { kind: "found", branch, path } };
    });
  return { root, spec, branch, phase, board, path, launch, seed, calls, deps, rows: () => readReservations(join(root, ".git")) };
}

test("direct launch respects dependency changes before admission and during placement", async () => {
  const f = target();
  const block = () => { f.phase.edges.needs = ["missing"]; };
  block();
  expect(await f.launch()).not.toContain("Launched:");
  expect(f.calls.placed).toBe(0);
  f.phase.edges.needs = [];
  expect(await f.launch("resume", block)).not.toContain("Launched:");
  expect(f.calls.placed).toBe(1);
  expect(f.rows()).toEqual([]);
  expect(f.deps.runner.calls.some(c => c[1] === "--bg")).toBeFalse();
});

test("only the saved answer can resume a file park", async () => {
  const f = target();
  f.spec.state.inFlight = [{ file: phaseInFlightFile("1"), text: "## Needs you\n- Parked then: Which?\n" }];
  const note = 'Anton answered q3 at now: "Yes"';
  expect(await f.launch(note)).not.toContain("Launched:");
  f.seed('## Questions\n- [q3] alpha 1 · asked then · "Which?"\n  - answer now (Anton): "Yes"\n');
  expect(await f.launch("answered q3")).not.toContain("Launched:");
  expect(f.rows()).toEqual([]);
  expect(await f.launch(note)).toContain("Launched:");
});

test("saved work keeps its assigned checkout even when missing from fresh picks", async () => {
  const f = target();
  f.spec.state.reviewed = false;
  f.seed("## Stood down\n- alpha 1 · tree /wrong · 1 of 2 done\n");
  expect(await f.launch()).not.toContain("Launched:");
  const file = f.seed("## Stood down\n- alpha 1 · tree " + f.path + " · 1 of 2 done\n- beta 3 · tree /later · pending\n");
  expect(await f.launch()).toContain("Launched:");
  const next = readFileSync(file, "utf8");
  expect(next).not.toContain("- alpha 1 · tree ");
  expect(next).toContain("- beta 3 · tree /later");

});

test("a completed group requires an unconsumed changes request on its held head", async () => {
  const f = target();
  f.phase.done = true;
  const head = "a".repeat(40);
  expect(await f.launch("requested changes on #7")).not.toContain("Launched:");
  f.board.prs = { ok: true, value: [{ branch: f.branch, state: "OPEN", number: 7, draft: false, url: "pr",
    labels: ["hold-for-review"], headRefOid: head, review: "changes-requested" }] };
  const run = f.deps.runner.run;
  f.deps.runner.run = (argv, options) => argv[0] === "gh" && argv[2]?.endsWith("/7/reviews")
    ? { code: 0, stdout: JSON.stringify([{ id: 42, state: "CHANGES_REQUESTED", commit_id: head }]), stderr: "" }
    : run(argv, options);
  f.seed("## Review launches\n- relaunched for review 42 · #7 · alpha 1\n");
  expect(await f.launch()).not.toContain("Launched:");
  expect(f.rows()).toEqual([]);
  f.seed();
  expect(await f.launch()).toContain("Launched:");
});

test("a named crew can resume a published partial handoff left in flight after the launch row was retired", async () => {
  const f = target();
  tree.write(".git/spec-board/crew/run-alpha.md", newRunFile({ spec: "alpha", runner: "anton", started: "then",
    overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  f.board.joinedActivity = new Map([["alpha#1", { wipIn: [f.path], tickedIn: [] }]]);
  const tasks = [task({ done: true }), task({ id: "1.2" })];
  const handoff = { by: "previous", at: "2026-12-17T20:00:00Z", note: "Continue at 1.2" };
  const publish = (live: boolean, saved: boolean) => {
    const docs = joinedDocs("alpha", [phaseDoc({ tasks, ...(saved && { handoff }) })]);
    f.board.plans = planSourceOf({ kind: "read", live, view: viewOf(docs) });
  };
  publish(true, false);
  expect(await f.launch()).not.toContain("Launched:");
  publish(false, true);
  expect(await f.launch()).not.toContain("Launched:");
  publish(true, true);
  f.phase.edges.needs = ["missing"];
  expect(await f.launch()).not.toContain("Launched:");
  f.phase.edges.needs = [];
  expect(await f.launch()).toContain("Launched:");
  expect(await f.launch()).not.toContain("Launched:");
  expect(f.calls.placed).toBe(1);
});

test("a newly blocked candidate does not consume the last slot", async () => {
  const f = target();
  const { fake } = tickPorts({ ready: [readyRow(), readyRow({ spec: "other" })] }, []);
  const picks: string[] = [];
  await crewTick(f.root, [], f.deps, { ...fake, launch: async request => {
    picks.push(request.spec);
    return request.spec === "alpha" ? { text: "changed before dispatch" } : fake.launch(request);
  } });
  expect(picks).toEqual(["alpha", "other"]);
});

test("a throw in placement releases only the unsent attempt for the next normal launch", async () => {
  const f = target();
  expect(await f.launch("go", () => { throw Error("setup failed"); })).toContain("setup failed");
  expect(f.rows()).toEqual([]);
  expect(await f.launch()).toContain("Launched:");
  expect(f.deps.runner.calls.filter(c => c[1] === "--bg")).toHaveLength(1);
});

test("a transport exception after intent cannot be treated as a failed preparation", async () => {
  const f = target();
  const run = f.deps.runner.run;
  let sends = 0;
  f.deps.runner.run = (argv, options) => {
    if (argv[1] === "--bg") { sends++; throw Error("lost"); }
    return run(argv, options);
  };
  expect(await f.launch()).toContain("unconfirmed");
  const unknown = f.rows();
  expect(unknown).toMatchObject([{ state: "outcome-unknown" }]);
  expect(await f.launch()).not.toContain("Launched:");
  expect(f.rows()).toEqual(unknown);
  expect(sends).toBe(1);
});

test("a brief write failure is still unsent", async () => {
  const f = target();
  const briefs = join(f.root, ".git/spec-board/crew/briefs");
  writeFileSync(briefs, "existing");
  expect(await f.launch()).toContain("preparation failed");
  expect(f.rows()).toEqual([]);
  unlinkSync(briefs);
  expect(await f.launch()).toContain("Launched:");
});

test("named setup and board placement exclude each other for the same spec only", async () => {
  const f = target();
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const pending = crewStart(f.root, ["--spec", "alpha"], f.deps, async () => {
    started.resolve();
    await gate.promise;
    return { ok: true, lines: [] };
  });
  try {
    await Promise.race([started.promise, pending.then(reason => { throw Error(reason); })]);
    expect(await f.launch()).not.toContain("Launched:");
    expect(f.calls.placed).toBe(0);
    expect(f.rows()).toEqual([]);
  } finally { gate.resolve(); await pending; }
});

test("an uncertain board dispatch holds named setup before a run entry exists", async () => {
  const f = target({ code: 1, stdout: "" });
  expect(await f.launch()).toContain("unconfirmed");
  const before = f.rows();
  expect(before).toMatchObject([{ state: "outcome-unknown" }]);
  const start = (spec: string) => crewStart(f.root, ["--spec", spec], f.deps, async () => ({ ok: true, lines: ["cut " + spec] }));
  expect(await start("alpha")).toContain("board crew");
  expect(await start("beta")).toContain("cut beta");
  expect(f.rows()).toEqual(before);
});
