import { crewTick } from "../commands/crew/tick";
import { crewPreview } from "../commands/crew/readiness";
import { selectionWorld } from "../commands/crew/tick-ports";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { crewLaunch } from "../commands/crew/launch";
import { launchCrewSession } from "../commands/crew/launch-session";
import { phaseInFlightFile } from "../core/in-flight";
import { readReservations } from "../crew/machine-participants";
import { crewStart } from "../commands/crew/overseer";
import { newRunFile, parseRunFile, transferOwner } from "../crew/run-state";
import { readClaudeWorkers } from "../runtime/claude/workers";
import { publishedBranch, strictRunner, stubRunner } from "./stub-runner";
import { boardInputs, NOW, readyRow, specFixture, workspaceView } from "./board-factories";
import { claudeIn, fastCrewDeps } from "./crew-fake-deps";
import { agent, env, OWN, tickPorts } from "./crew-tick-fast";
import { startIndependent } from "../crew/independent";
import { heldClaim, phaseState } from "./factories";
import { createTree, type Tree } from "./tree";
import { planSourceOf } from "../plan/read-plans";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, releaseRequest, task } from "./record-factories";
import { questionDocPath, specDocPath } from "../plan/kinds";

let tree: Tree;
beforeEach(() => { tree = createTree("targets-"); });
afterEach(() => tree.cleanup());

function target(dispatch = { stdout: "backgrounded · abc · alpha execute 1", code: 0 }, branch = "feat/alpha") {
  const root = realpathSync(tree.root);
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

test("independent work cannot take a turn until the targeted phase becomes ineligible", async () => {
  const f = target();
  const jobs = Array.from({ length: 6 }, (_, i) => agent("busy" + i, "working", "other execute " + (i + 1)));
  f.deps.agents = () => ({ ok: true, value: jobs });
  expect(await f.launch()).toContain("6 of 6");
  jobs.pop();
  const take = () => startIndependent(f.root, f.deps, "another", "1", true);
  expect((await take()).ok).toBeFalse();
  expect(f.rows()).toEqual([]);
  f.phase.edges.needs = ["missing"];
  expect(await f.launch()).not.toContain("Launched:");
  expect(f.calls.placed).toBe(0);
  expect((await take()).ok).toBeTrue();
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

test("a lane whose phase is done sends a review of the final PR to that PR's worker", async () => {
  const f = target();
  f.phase.done = true;
  f.phase.edges.pr = "A";
  f.spec.node.specBranch = { cutFrom: "main", shipAlone: [] };
  tree.write(".git/spec-board/crew/run-alpha.md", newRunFile({ spec: "alpha", runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  expect(await f.launch()).toContain("crew launch babysit alpha default hold --review");
  expect(f.calls.placed).toBe(0);
  expect(f.rows()).toEqual([]);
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

test("a normal tick resumes a handed-off checkout after an answer, without a continuation request", async () => {
  const f = target();
  const { root, board, deps, path } = f;
  const branch = "feat/alpha-pr-d";
  f.phase.edges.pr = "D";
  f.spec.node.specBranch = { cutFrom: "a".repeat(40), shipAlone: [] };
  tree.write(".git/spec-board/crew/run-alpha.md", newRunFile({ spec: "alpha", runner: "anton", started: "then",
    overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  board.workspaces = [workspaceView(path, [], { branch })];
  board.joinedActivity = new Map([["alpha#1", { wipIn: [path], tickedIn: [] }]]);
  const handoff = { by: "previous", at: "2026-12-17T20:00:00Z", note: "Continue at 1.2" };
  const answer = { by: "anton", at: "2026-12-17T21:00:00Z", text: "Check the saved file only." };
  const publish = (answered: boolean, gated = false) => {
    const tasks = [task({ done: true }), task({ id: "1.2", gate: gated }), task({ id: "1.3", gate: true })];
    const docs = joinedDocs("alpha", [phaseDoc({ pr: "D", tasks, handoff })], { specBranch: f.spec.node.specBranch });
    board.plans = planSourceOf({ kind: "read", live: true, view: viewOf({ ...docs,
      [questionDocPath("alpha", "q14")]: questionDoc({ id: "q14", about: "alpha#1", ...(answered && { answer }) }) }) });
  };
  const preview = () => crewPreview(root, "alpha", deps, board);
  const tick = (...flags: string[]) => {
    const { launch, ...ports } = tickPorts(selectionWorld(board, NOW), []).fake;
    return crewTick(root, ["--spec", "alpha", ...flags], deps, ports);
  };
  const sends = () => deps.runner.calls.filter(command => command[1] === "--bg");
  let reopen = true;
  deps.place = async () => {
    if (reopen) publish(false);
    return { ok: true, value: { kind: "found", path, branch } };
  };
  publish(false);
  expect(await preview()).toContain("Crew picks none");
  expect(await tick()).toContain("1 to decide");
  publish(true, true);
  expect(await tick()).toContain("approval required for 1.2");
  publish(true);
  expect(await preview()).toContain("Crew picks 1 (resume)");
  expect(await tick("--no-launch")).toContain("Scheduling skipped");
  expect(await tick()).toContain("has an unanswered question");
  expect(f.rows()).toEqual([]);
  expect(sends()).toHaveLength(0);
  reopen = false;
  publish(true);
  expect(await tick()).toContain("1 launched");
  expect(await tick()).toContain("0 launched");
  expect(sends()).toHaveLength(1);
});

test("a completed shared-file lane can unblock another lane only through verified integration", async () => {
  const f = target();
  const { board, root, path, deps } = f;
  const spec = "alpha";
  const branch = "feat/alpha-pr-g";
  const prior = phaseState({ id: "3b", done: true });
  Object.assign(prior.edges, { declared: true, pr: "C" });
  const next = phaseState({ id: "3c" });
  Object.assign(next.edges, { declared: true, pr: "G", sameFilesAs: ["3b"] });
  const fixture = specFixture(spec, { phases: [prior, next] });
  fixture.node.specBranch = { cutFrom: "c".repeat(40), shipAlone: [] };
  const recorded = "a".repeat(40), source = "b".repeat(40), base = "c".repeat(40);
  const work = task({ id: "3b.1", done: true, evidence: recorded + " on origin/feat/alpha-pr-c" });
  const plan = joinedDocs(spec, [phaseDoc({ id: "3b", pr: "C", tasks: [work] }),
    phaseDoc({ id: "3c", pr: "G", sameFilesAs: ["3b"] })], { specBranch: fixture.node.specBranch });
  const activity = { tickedIn: [] as string[], wipIn: [], built: { prGroup: "C", prNotOpened: false } };
  Object.assign(board, boardInputs([fixture], { sessions: { ok: true, value: [] },
    plans: planSourceOf({ kind: "read", live: true, view: viewOf(plan) }),
    joinedActivity: new Map([["alpha#3b", activity]]) }));
  tree.write(".git/spec-board/crew/run-alpha.md", newRunFile({ spec, runner: "anton", started: "then",
    overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  const { run } = deps.runner;
  const pinned = strictRunner(publishedBranch("feat/alpha", base));
  let merged = false, claimed = false, dirty = false, placed = false;
  deps.runner.run = (args, opts) => {
    const ok = (stdout: string) => ({ stdout, stderr: "", code: 0 });
    // The board lives in this test's world, not on an origin.
    if (args[1] === "remote") return { ...ok(""), code: 2 };
    if (args[1] === "ls-remote" && args.includes("refs/heads/feat/alpha-pr-c")) {
      const refs = [source + "\trefs/heads/feat/alpha-pr-c", base + "\trefs/heads/feat/alpha"];
      if (claimed && args.includes("refs/spec-claims/alpha/3b")) refs.push(base + "\trefs/spec-claims/alpha/3b");
      return ok(refs.join("\n"));
    }
    if (args.some(arg => arg.endsWith("/feat/alpha") || arg.endsWith("/feat/alpha^{commit}")) || args.at(-1) === base && args[1] === "fetch") return pinned.run(args, opts);
    if (args[2] === "merge-base") {
      const known = args[4] === recorded && [source, base].includes(args[5]!);
      return { ...ok(""), code: known || (merged && args[4] === source && args[5] === base) ? 0 : 1 };
    }
    if (opts?.cwd === "/prior" && args[2] === "status" && dirty) return ok("?? unsaved");
    if (args[1] === "branch" && opts?.cwd === path) return ok(branch);
    if (args[1] === "rev-parse" && args[2] === "HEAD" && opts?.cwd === path) return ok(base);
    return run(args, opts);
  };
  const preview = () => crewPreview(root, spec, deps, board);
  const tick = () => {
    const { launch, ...ports } = tickPorts(selectionWorld(board, NOW), []).fake;
    return crewTick(root, ["--spec", spec], deps, ports);
  };
  deps.place = async () => {
    if (!placed) claimed = true;
    placed = true;
    return { ok: true, value: { kind: "found", path, branch } };
  };
  expect(await preview()).toContain("has not reached the shared feature branch");
  merged = true;
  activity.tickedIn.push("/prior");
  dirty = true;
  expect(await tick()).toContain("shared checkout has edits");
  activity.tickedIn.length = 0;
  expect(await preview()).toContain("Crew picks 3c");
  expect(await tick()).toContain("shared claim");
  expect(f.rows()).toEqual([]);
  expect(await preview()).toContain("Crew picks none");
  claimed = false;
  // A release was asked for: neither the crew's own pick nor a launch by name gets as far as a folder.
  const { plans } = board;
  const { place } = deps;
  deps.place = async () => { throw Error("placed"); };
  board.plans = planSourceOf({ kind: "read", live: true, view: viewOf({ ...plan, [specDocPath(spec)]: { ...plan[specDocPath(spec)], release: releaseRequest() } }) });
  for (const held of [await tick(), await crewLaunch(root, ["execute", spec, "3c", "--note", "go"], deps)])
    expect(held).toContain("asked for by Anton");
  expect(f.rows()).toEqual([]);
  Object.assign(board, { plans });
  deps.place = place;
  expect(await tick()).toContain("1 launched");
  expect(await tick()).toContain("0 launched");
  expect(deps.runner.calls.filter(call => call[1] === "--bg")).toHaveLength(1);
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

test.each(["placement", "dispatch"])("a run replaced during %s keeps the reservation and never writes into the new run", async stage => {
  const f = target();
  const file = join(f.root, ".git/spec-board/crew/run.md");
  const next = readFileSync(file, "utf8").replace(/^started: .*$/m, "started: later");
  const replaceAt = (at: string) => { if (at === stage) writeFileSync(file, next); };
  const run = f.deps.runner.run;
  f.deps.runner.run = (argv, options) => {
    if (argv[1] === "--bg") replaceAt("dispatch");
    return run(argv, options);
  };
  expect(await f.launch("go", () => replaceAt("placement"))).not.toContain("Launched:");
  expect(readFileSync(file, "utf8")).toBe(next);
  expect(f.rows()).toHaveLength(1);
  expect(f.deps.runner.calls.filter(c => c[1] === "--bg")).toHaveLength(stage === "placement" ? 0 : 1);
});

test("a launch refused after its folder was bound and before the send gives its reservation back", async () => {
  const f = target();
  const file = join(f.root, ".git/spec-board/crew/run.md");
  const place = async () => ({ ok: true as const, value: { kind: "found" as const, branch: f.branch, path: f.path } });
  const read = () => {
    // Another overseer takes the crew over in between.
    if (f.rows()?.[0]?.state === "outcome-unknown") writeFileSync(file, transferOwner(readFileSync(file, "utf8"), "b8777164-0d07-4950-a27e-f5187ba29739", "mac")!);
    return readFileSync(file, "utf8");
  };
  const request = { subCommand: "execute" as const, spec: "alpha", target: "1", hold: false, notes: [] };
  const result = await launchCrewSession(request, { path: file, projectDir: f.root, read, write: text => writeFileSync(file, text) }, f.deps, place);
  expect(result.text).toContain("the run or its controller changed");
  expect(result.uncertain).toBeUndefined();
  expect(f.deps.runner.calls.some(c => c[1] === "--bg")).toBeFalse();
  expect(f.rows()).toEqual([]);
});

test("a brief write failure is still unsent", async () => {
  const f = target();
  const briefs = join(f.root, ".git/spec-board/crew/briefs");
  writeFileSync(briefs, "existing");
  expect(await f.launch()).toContain("cannot read the closed launches");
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
  const f = target({ code: 0, stdout: "" });
  expect(await f.launch()).toContain("unconfirmed");
  const before = f.rows();
  expect(before).toMatchObject([{ state: "outcome-unknown" }]);
  const start = (spec: string) => crewStart(f.root, ["--spec", spec], f.deps, async () => ({ ok: true, lines: ["cut " + spec] }));
  expect(await start("alpha")).toContain("board crew");
  expect(await start("beta")).toContain("cut beta");
  expect(f.rows()).toEqual(before);
});

test("a targeted worker can coordinate a cross-spec code-map overlap while tick waits", async () => {
  const f = target(undefined, "feat/alpha-pr-p");
  const shared = ".github/ci-change-map.yml";
  f.spec.node.specBranch = { cutFrom: "a".repeat(40), shipAlone: [] };
  f.phase.edges.pr = "P";
  const other = specFixture("directory", { phases: [phaseState()], codeMapPaths: [shared] });
  f.spec.node.codeMapPaths = [shared, "ops/check.ts"];
  const claim = heldClaim("live", { spec: "directory", phase: "1", workspace: "/directory" });
  Object.assign(f.board, boardInputs([f.spec, other], { sessions: { ok: true, value: [] }, claims: [claim] }));
  tree.write(".git/spec-board/crew/run-alpha.md", newRunFile({ spec: "alpha", runner: "anton", started: "then",
    overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  const note = "Preserve the directory filter and add the new Bun filter separately.";
  const preview = await crewPreview(f.root, "alpha", f.deps, f.board);
  expect(preview).toContain(shared);
  const tick = await crewTick(f.root, ["--spec", "alpha"], f.deps, tickPorts(selectionWorld(f.board, NOW), []).fake);
  expect(tick).toContain("0 launched");
  expect(await f.launch("")).toContain(shared);
  const changed = await f.launch(note, () => { other.node.codeMapPaths.push("ops/check.ts"); });
  expect(changed).not.toContain("Launched:");
  expect(f.calls.placed).toBe(1);
  expect(f.rows()).toEqual([]);
  other.node.codeMapPaths = [shared];
  f.board.claims = [claim, heldClaim("live", { spec: "alpha", phase: "1", workspace: f.path })];
  expect(await f.launch(note)).not.toContain("Launched:");
  f.board.claims = [claim];
  expect(await f.launch(note)).toContain("Launched:");
  expect(await f.launch(note)).not.toContain("Launched:");
  expect(f.deps.runner.calls.filter(c => c[1] === "--bg")).toHaveLength(1);
  expect(readFileSync(join(f.root, ".git/spec-board/crew/briefs/alpha#1.md"), "utf8")).toContain(note);
  expect(tick).toContain(shared);
});

// The real reader on a temporary Claude home. `old` is a worker from an earlier launch, its process kept or gone.
const OLD_WORKER = "a0000001";
function claudeHome(f: ReturnType<typeof target>) {
  const start = "Thu Oct  1 22:53:33 2026";
  const home = join(f.root, "claude");
  const session = (pid: number, sessionId: string, cwd = "/old") => tree.write(`claude/sessions/${pid}.json`,
    JSON.stringify({ pid, sessionId, cwd, procStart: start, updatedAt: "2026-10-01T10:00:00Z", status: "busy" }));
  session(1001, OWN);
  session(1002, OLD_WORKER + "-1234-4567-8912-123456789abc");
  const job = (id: string, name: string, cwd = "/old") => tree.write(`claude/jobs/${id}/state.json`,
    JSON.stringify({ sessionId: id + "-1234-4567-8912-123456789abc", name, cwd, state: "working", updatedAt: "2026-10-01T10:00:00Z" }));
  job(OLD_WORKER, "old");
  const alive = new Set([1001, 1002]);
  f.deps.claudeHome = home;
  f.deps.hosts.claude = claudeIn(() => f.deps, () => readClaudeWorkers(home, stubRunner([[["ps"], { stdout: [...alive].map(pid => `${pid} ${start}\n`).join("") }]]), f.deps.now()));
  return { stop: () => { alive.delete(1002); }, resume: () => { alive.add(1002); },
    start(id: string, cwd: string) {
      job(id, "alpha execute 1", cwd);
      session(1003, id + "-1234-4567-8912-123456789abc", cwd);
      alive.add(1003);
    } };
}
const oldRow = (title: string) => `- ${OLD_WORKER} · ${title} · 2026-10-01T10:00:00Z`;
const runOf = (spec: string, title: string) => newRunFile({ spec, runner: "anton", started: "then", overseer: OWN,
  caps: { workers: 1, babysitters: 1 } }).replace("## Launched\n", "## Launched\n" + oldRow(title) + "\n");
const sends = (f: ReturnType<typeof target>) => f.deps.runner.calls.filter(c => c[1] === "--bg").length;

test("an old row of another spec stops a launch on shared files only while its worker runs", async () => {
  const f = target();
  const claude = claudeHome(f);
  const other = specFixture("directory", { phases: [phaseState()], codeMapPaths: ["src/shared.ts"] });
  f.spec.node.codeMapPaths = ["src/shared.ts"];
  Object.assign(f.board, boardInputs([f.spec, other], { sessions: { ok: true, value: [] } }));
  tree.write(".git/spec-board/crew/run-directory.md", runOf("directory", "directory execute 1"));
  expect(await f.launch()).toBe("crew launch: alpha 1 held · shares 1 file (src/shared.ts) with directory execute 1, still running"
    + ` in run-directory.md (worker ${OLD_WORKER}). Tried again when it ends. Nothing to do.`);
  expect([f.calls.placed, sends(f), f.rows()?.length]).toEqual([0, 0, 0]);
  claude.stop();
  const claimed = specFixture("invoices", { phases: [phaseState()], codeMapPaths: ["src/shared.ts"] });
  Object.assign(f.board, boardInputs([f.spec, other, claimed], { sessions: { ok: true, value: [] },
    claims: [heldClaim("live", { spec: "invoices", phase: "1", workspace: "/invoices" })] }));
  const warning = await f.launch("");
  expect(warning).toContain("overlaps invoices on src/shared.ts");
  expect(warning).not.toContain("directory");
  expect(await f.launch("Keep both changes.")).toContain("Launched:");
});

test("a new launch replaces its ended row in the same run file, and never one whose worker runs", async () => {
  const started = "abc12345";
  const f = target({ stdout: "backgrounded · " + started + " · alpha execute 1", code: 0 });
  const claude = claudeHome(f);
  const file = tree.write(".git/spec-board/crew/run-alpha.md", runOf("alpha", "alpha execute 1"));
  const before = readFileSync(file, "utf8");
  const running = await f.launch();
  expect(running).toContain("alpha execute 1, still running");
  expect([readFileSync(file, "utf8"), sends(f), f.calls.placed]).toEqual([before, 0, 0]);
  claude.stop();
  expect(await f.launch("resume", claude.resume), "it came back while the folder was placed").toContain("still running");
  expect([readFileSync(file, "utf8"), sends(f), f.rows()?.length]).toEqual([before, 0, 0]);
  claude.stop();
  const { asyncRunner } = f.deps;
  f.deps.asyncRunner = { run(argv, options) {
    if (argv[1] === "--bg") claude.start(started, f.path);
    return asyncRunner.run(argv, options);
  } };
  expect(await f.launch()).toContain("Launched:");
  const listed = () => parseRunFile(readFileSync(file, "utf8")).launched.map(entry => entry.id);
  expect(listed()).toEqual([started]);
  expect(readFileSync(file, "utf8")).toContain("replaces " + OLD_WORKER);
  // The process stopped after the send, before the row was written. The next tick writes it over the ended one.
  writeFileSync(file, before);
  const { fake } = tickPorts(selectionWorld(f.board, NOW), []);
  await crewTick(f.root, ["--spec", "alpha"], f.deps, fake);
  expect(listed()).toEqual([started]);
  expect(sends(f)).toBe(1);
});
