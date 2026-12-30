import { afterEach, expect, test } from "bun:test";
import type { Assignment } from "../crew/assignment";
import { closeQuestion } from "../crew/run-notes";
import type { Worker } from "../crew/rules/crews";
import { askForCrew, answerForCrew } from "../commands/crew/crew-questions";
import { phaseInFlightFile } from "../core/in-flight";
import { planSourceOf } from "../plan/read-plans";
import { HOLD_LABEL } from "../pr/checks/rollup";
import { boardInputs, specFixture } from "./board-factories";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { heldClaim, phaseEdges, phaseState } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { FIX } from "./lane-world";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });
const newCrew = async (options?: Parameters<typeof crewInHub>[0]) => crew = await crewInHub(options);
const launched = async (options?: Parameters<typeof crewInHub>[0]) => {
  const f = await newCrew(options);
  expect(await f.launch("execute", "alpha", "1")).toEndWith("Launched: background dead0001 · alpha execute 1");
  return f;
};

// What the newest worker's first command learns about its launch.
async function arrived<T>(f: Pick<CrewInHub, "workers" | "session">, look: (assignment: Assignment) => T): Promise<T> {
  const session = f.workers().at(-1)!.session!.split("-")[0]!;
  let seen: { value: T } | undefined;
  await f.session(session + "-1234-4567-8912-123456789abc").run("context execute alpha 1", async ({ assignment }) => {
    if (assignment) seen = { value: look(assignment) };
    return "";
  });
  if (!seen) throw Error(session + " has no assignment");
  return seen.value;
}
const sentFor = (f: Parameters<typeof arrived>[0]) => arrived(f, (assignment) => assignment.sentFor);

test("the overseer names a phase, and its worker gets the folder, the note and a slot", async () => {
  const f = await newCrew();
  const text = await f.launch("execute", "alpha", "phase-1", "--note", "Look in src/b.ts", "--controller", "from an old conversation");
  expect(text).toBe(`Tree: ${f.lane} · feat/alpha-pr-a · existing\nLaunched: background dead0001 · alpha execute 1`);
  expect(f.brief()).toContain("- Look in src/b.ts");
  expect(f.workers()).toMatchObject([{ state: "started", target: "1", slot: 1, run: f.runs()[0]!.id, session: "dead0001" }]);
  expect(await f.launch("execute", "alpha", "1")).toContain("alpha 1 held");
  expect(await f.launch("execute", "alpha")).toStartWith("usage: crew launch");
  expect(f.sent()).toBe(1);
});

test("a phase that was given up starts again only with a note, also when nobody ticked since its worker died", async () => {
  const f = await launched();
  f.git.status = " M src/a.ts\0";
  f.die();
  f.later();
  expect(await f.launch("execute", "alpha", "2")).toContain("1 file with unsaved edits of alpha execute 1");
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched: background dead0002");
  f.die();
  f.later();
  expect(await f.launch("execute", "alpha", "1")).toContain("No progress: alpha execute 1 · 2 tries");
  expect(await f.launch("execute", "alpha", "1", "--note", "Look in src/b.ts")).toContain("Launched: background dead0003");
  expect(f.workers().map(({ state }) => state)).toEqual(["ended", "ended", "started"]);
});

test("a finished phase starts only to bring its commits to the shared branch", async () => {
  const f = await launched();
  f.state.done = ["1"];
  Object.assign(f.git, { head: FIX, own: 2 });
  f.die();
  f.later();
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched: background dead0002");
  expect(f.brief()).toContain("Only the merge back is left");
  expect(f.brief()).toContain("If a task is open again when you arrive, claim nothing");
  expect(await sentFor(f)).toEqual({ mergeBack: true });
  f.git.merged = true;
  f.die();
  f.later();
  expect(await f.launch("execute", "alpha", "1")).toContain("alpha 1 held · it is done");
});

test("what can't be prepared leaves no slot taken, and a start nobody heard of keeps it", async () => {
  const f = await newCrew();
  const { place } = f.deps;
  f.deps.place = async () => ({ ok: false, reason: "disk full" });
  expect(await f.launch("execute", "alpha", "1")).toBe("crew launch: disk full");
  f.deps.place = place;
  f.state.lost = true;
  expect(await f.launch("execute", "alpha", "1")).toContain("nobody knows yet whether alpha execute 1 started");
  expect(f.workers().map(({ state, slot }) => [state, slot])).toEqual([["withdrawn", 1], ["uncertain", 1]]);
  expect(await f.launch("execute", "alpha", "1")).toContain("alpha 1 held");
});

test("a spec with a crew of its own is started by that crew alone, and never while it is paused", async () => {
  const f = await newCrew({});
  f.add({ runs: [{ ...f.runs()[0]!, id: "own", spec: "alpha", overseer: "somebody-else" }] });
  expect(await f.launch("execute", "alpha", "1")).toBe("crew launch: another session took this crew over");
  f.change({ state: "paused" });
  f.crews.store.change((all) => ({ ok: true, value: { ...all, runs: all.runs.map((run) => run.id === "own" ? { ...run, state: "finished" } : run) } }));
  expect(await f.launch("execute", "alpha", "1")).toBe("crew launch: this crew is paused");
  expect(f.sent()).toBe(0);
});

test("a babysitter takes no slot and keeps its hold", async () => {
  const f = await newCrew();
  expect(await f.launch("babysit", "alpha", "A", "hold")).toEndWith("Launched: background dead0001 · alpha babysit A");
  expect(f.workers()).toMatchObject([{ kind: "babysit", target: "A", launch: { hold: true } }]);
  expect(f.workers()[0]?.slot).toBeUndefined();
  expect(await f.launch("babysit", "alpha", "B")).toContain("this crew has its 1 babysitters already");
});

test("a worker that still has its session is told by hand, one that ended is woken once and gets its place back", async () => {
  const f = await launched();
  f.later();
  expect(await f.message("dead0001")).toBe('Not sent. dead0001 still has its session → SendMessage "alpha execute 1"');
  f.jobs.get("dead0001")!.settled = true;
  f.die();
  expect(await f.message("dead0001")).toBe("crew message: alpha execute 1 has ended. Add --resume to wake it");
  expect(f.workers()).toMatchObject([{ state: "ended" }]);
  expect(await f.message("dead0001", "--resume")).toBe("dead0001 has the message and works again");
  expect(f.woken).toEqual([expect.stringMatching(/^Your crew overseer sent this(.|\n)*Fix the type error too$/)]);
  expect(f.workers()).toMatchObject([{ state: "started", slot: 1 }]);
  expect(await f.message("dead0009")).toBe("crew message: dead0009 is no worker of this crew");
});

test("nobody is woken without a free slot, its folder and branch or a running crew, and a lost message is not sent twice", async () => {
  const f = await launched();
  f.later();
  f.jobs.get("dead0001")!.settled = true;
  f.die();
  f.change({ state: "paused" });
  expect(await f.message("dead0001", "--resume")).toBe("crew message: this crew is paused");
  f.change({ state: "running" });
  const { run } = f.deps.runner;
  f.deps.runner.run = (argv, options) => argv.includes("--show-current") ? { code: 0, stdout: "feat/other\n", stderr: "" } : run(argv, options);
  expect(await f.message("dead0001", "--resume")).toContain("its folder is gone or on another branch");
  f.deps.runner.run = run;
  // It ended, and others took every slot.
  expect(await f.message("dead0001")).toContain("has ended");
  const other = (slot: number): Worker => ({ id: "x" + slot, project: "elsewhere", host: "codex", kind: "execute", spec: "other", target: String(slot), title: "other execute " + slot, madeAt: 0, state: "started", slot, session: "codex-t" + slot });
  f.add({ workers: [1, 2, 3, 4, 5, 6].map(other) });
  expect(await f.message("dead0001", "--resume")).toContain("every slot is taken");
  f.crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((worker) => worker.id === "x6" ? { ...worker, state: "released" } : worker) } }));
  f.state.lost = true;
  expect(await f.message("dead0001", "--resume")).toContain("nobody knows whether dead0001 got it");
  expect(await f.message("dead0001", "--resume")).toContain("Don't send it again");
  expect(f.woken).toEqual([]);
});

// A crew whose board has one phase in lane A, for a rule that lane-world's board can't show.
async function onePhase(crew: Parameters<typeof crewInHub>[0] = {}) {
  const f = await newCrew(crew);
  const phase = phaseState({ edges: phaseEdges({ declared: true, pr: "A" }) });
  const spec = specFixture("alpha", { phases: [phase] });
  if (crew?.spec) spec.node.specBranch = { cutFrom: "a".repeat(40), shipAlone: [] };
  const board = boardInputs([spec], { sessions: { ok: true, value: [] } });
  f.deps.observeBoard = async () => ({ ok: true, value: board });
  const { place } = f.deps;
  // Happens while the folder is made.
  const meanwhile = (happen: () => void) => { f.deps.place = async (...args) => { happen(); return place!(...args); }; };
  return { ...f, phase, spec, board, meanwhile };
}

test("a dependency that appears before the start, or while the folder is made, stops it", async () => {
  const f = await onePhase();
  const block = () => { f.phase.edges.needs = ["missing"]; };
  block();
  expect(await f.launch("execute", "alpha", "1")).not.toContain("Launched:");
  expect(f.workers()).toEqual([]);
  f.phase.edges.needs = [];
  f.meanwhile(block);
  expect(await f.launch("execute", "alpha", "1")).not.toContain("Launched:");
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }]);
  expect(f.sent()).toBe(0);
});

test("the look before a start asks for a board read after the first look, and nothing starts without one", async () => {
  const f = await onePhase();
  const asked: (number | undefined)[] = [];
  const first = f.deps.now().getTime();
  f.deps.observeBoard = async (after) => {
    asked.push(after);
    return after === undefined ? { ok: true, value: f.board } : { ok: false, reason: "nobody could read the remote" };
  };
  expect(await f.launch("execute", "alpha", "1")).toContain("nobody could read the remote");
  expect(asked).toEqual([undefined, first]);
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }]);
  expect(f.sent()).toBe(0);
});

test("a parked phase starts with the answer its overseer saved, and with nothing else", async () => {
  const f = await onePhase();
  f.spec.state.inFlight = [{ file: phaseInFlightFile("1"), text: "## Needs you\n- Parked then: Which?\n" }];
  const launch = () => f.launch("execute", "alpha", "1", "--note", 'Anton answered: "Yes, the first"');
  expect(await launch()).toContain('waits for an answer to "Which?"');
  expect(askForCrew(["Which?", "--about", "alpha", "--phase", "1"], f.crews, f.deps)).toContain("Question 1 saved");
  expect(await launch()).toContain("waits for an answer");
  answerForCrew(["1", "Yes, the first"], f.crews, f.deps);
  askForCrew(["Never answered?", "--about", "alpha", "--phase", "1"], f.crews, f.deps);
  closeQuestion(f.crews.hub, f.runs()[0]!.id, 2, 1);
  expect(await f.launch("execute", "alpha", "1", "--note", "answered q1")).toContain("waits for an answer");
  expect(await launch()).toContain("Launched:");
  const known = await arrived(f, ({ answerTo }) => ["Which?", "Another?", "Never answered?"].map(question => answerTo(question) ?? "none"));
  expect(known).toEqual(["Yes, the first", "none", "none"]);
  // An answer that came after the start was not given to this worker.
  f.crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((worker) => ({ ...worker, madeAt: worker.madeAt - 60_000 })) } }));
  expect(await arrived(f, ({ answerTo }) => answerTo("Which?"))).toBeUndefined();
});

test("a finished group starts again only for a new request for changes on its held head", async () => {
  const f = await onePhase();
  const head = "a".repeat(40);
  f.phase.done = true;
  const launch = () => f.launch("execute", "alpha", "1", "--note", "requested changes on #7");
  expect(await launch()).toContain("its held PR has no new changes request");
  f.board.prs = { ok: true, value: [{ branch: "feat/alpha-pr-a", state: "OPEN", number: 7, draft: false, url: "pr", labels: [HOLD_LABEL], headRefOid: head, review: "changes-requested" }] };
  const { run } = f.deps.runner;
  f.deps.runner.run = (argv, options) => argv[0] === "gh" && argv[2]?.endsWith("/7/reviews") ? { code: 0, stdout: JSON.stringify([{ id: 42, state: "CHANGES_REQUESTED", commit_id: head }]), stderr: "" } : run(argv, options);
  expect(await launch()).toContain("Launched:");
  expect(f.workers()[0]?.launch?.review).toContain("review 42 · #7");
  expect(await sentFor(f)).toEqual({ review: "relaunched for review 42 · #7 · alpha 1" });
  f.jobs.get("dead0001")!.settled = true;
  f.die();
  f.later();
  expect(await launch()).toContain("its held PR has no new changes request");
});

test("a review of the shared PR goes to that PR's worker, not to a lane", async () => {
  const f = await onePhase({ spec: "alpha" });
  f.phase.done = true;
  expect(await f.launch("execute", "alpha", "1")).toContain("crew launch babysit alpha default hold --review");
  expect(f.sent()).toBe(0);
});

test("a half-done phase that was handed off goes on in its folder once the hand-off is published", async () => {
  const f = await onePhase({ spec: "alpha" });
  f.board.joinedActivity = new Map([["alpha#1", { wipIn: [f.lane], tickedIn: [] }]]);
  const handoff = { by: "previous", at: "2026-12-17T20:00:00Z", note: "Continue at 1.2" };
  const publish = (live: boolean, saved: boolean, gate = false) => {
    const docs = joinedDocs("alpha", [phaseDoc({ pr: "A", tasks: [task({ done: true }), task({ id: "1.2", ...(gate && { gate }) })], ...(saved && { handoff }) })], { specBranch: f.spec.node.specBranch });
    f.board.plans = planSourceOf({ kind: "read", live, view: viewOf(docs) });
  };
  for (const [live, saved] of [[true, false], [false, true]] as const) {
    publish(live, saved);
    expect(await f.launch("execute", "alpha", "1")).not.toContain("Launched:");
  }
  publish(true, true, true);
  expect(await f.launch("execute", "alpha", "1")).toContain("approval required for 1.2");
  publish(true, true);
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched:");
});

test("files shared with work in flight elsewhere need a note, and nothing goes past a clash that appeared since", async () => {
  const f = await onePhase({ spec: "alpha" });
  const shared = ".github/ci-change-map.yml", note = ["--note", "Keep their filter and add ours"];
  const other = specFixture("directory", { phases: [phaseState()], codeMapPaths: [shared] });
  f.spec.node.codeMapPaths = [shared, "ops/check.ts"];
  Object.assign(f.board, boardInputs([f.spec, other], { sessions: { ok: true, value: [] }, claims: [heldClaim("live", { spec: "directory", phase: "1", workspace: "/directory" })] }));
  expect(await f.launch("execute", "alpha", "1")).toContain(`overlaps directory on ${shared}`);
  f.meanwhile(() => { other.node.codeMapPaths = [shared, "ops/check.ts"]; });
  expect(await f.launch("execute", "alpha", "1", ...note)).not.toContain("Launched:");
  f.meanwhile(() => {});
  expect(await f.launch("execute", "alpha", "1", ...note)).toContain("Launched:");
});

test("a worker on another spec keeps shared files to itself only while it is there", async () => {
  const f = await onePhase({ spec: "alpha" });
  const other = specFixture("directory", { phases: [phaseState()], codeMapPaths: ["src/shared.ts"] });
  f.spec.node.codeMapPaths = ["src/shared.ts"];
  Object.assign(f.board, boardInputs([f.spec, other], { sessions: { ok: true, value: [] } }));
  f.add({ workers: [{ id: "x", project: f.crews.project, host: "codex", kind: "execute", spec: "directory", target: "1", title: "directory execute 1", madeAt: 0, state: "started", slot: 6, session: "codex-x" }] });
  expect(await f.launch("execute", "alpha", "1")).toContain("alpha 1 held · shares 1 file (src/shared.ts) with directory execute 1");
  f.crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((worker) => worker.id === "x" ? { ...worker, state: "ended" } : worker) } }));
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched:");
});

test("a note gets no phase past a plan the overseer has not read, or past files another lane still changes", async () => {
  const f = await onePhase({ spec: "alpha" });
  const before = f.board.plans;
  f.board.plans = planSourceOf({ kind: "read", live: true, view: viewOf(joinedDocs("alpha", [phaseDoc({ pr: "A", tasks: [task({ text: "Check the reader on production" })] })], { specBranch: f.spec.node.specBranch })) });
  expect(await f.launch("execute", "alpha", "1", "--note", "go")).toContain("its plan was not read since it changed");
  f.board.plans = before;
  const earlier = phaseState({ id: "0", done: true, edges: phaseEdges({ declared: true, pr: "C" }) });
  f.phase.edges.sameFilesAs = ["0"];
  const spec = specFixture("alpha", { phases: [earlier, f.phase] });
  spec.node.specBranch = f.spec.node.specBranch;
  Object.assign(f.board, boardInputs([spec], { sessions: { ok: true, value: [] }, joinedActivity: new Map([["alpha#0", { wipIn: ["/earlier"], tickedIn: [], built: { prGroup: "C", prNotOpened: false } }]]) }));
  expect(await f.launch("execute", "alpha", "1", "--note", "go")).toContain("unsettled shared work from phase 0");
  expect(f.sent()).toBe(0);
});
