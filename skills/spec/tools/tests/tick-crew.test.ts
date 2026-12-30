import { storeReleased } from "../claims/claim-store";
import { putClaim } from "./claims-in-hub";
import { afterEach, expect, test } from "bun:test";
import { answerForCrew, askForCrew } from "../commands/crew/crew-questions";
import type { Worker } from "../crew/rules/crews";
import { planSourceOf } from "../plan/read-plans";
import { RECORD_REF } from "../record/layout";
import { readyRow } from "./board-factories";
import { claudeIn } from "./crew-fake-deps";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { FIX } from "./lane-world";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { planned } from "./release-world";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });
async function started(options?: Parameters<typeof crewInHub>[0]) {
  const f = crew = await crewInHub(options);
  expect(await f.tick()).toContain("1 launched");
  expect(f.brief()).toContain("phase 1");
  return f;
}

test("a finished phase whose commits are only on the lane is started again to merge it back, and only for that", async () => {
  const f = await started();
  expect(f.workers()).toMatchObject([{ state: "started", slot: 1, target: "1", cwd: f.lane }]);
  Object.assign(f.git, { head: FIX, own: 2 });
  f.state.done = ["1"];
  f.die();
  const report = await f.tick();
  expect(report).toContain("Ready again: alpha execute 1 · worker not running (no job or process left) · its commits have not reached the shared branch. The next worker runs merge-back.");
  expect(report).toContain("Launched: background dead0002 · alpha execute 1\nTick: 1 closed out · 1 launched · 0 for you");
  expect(f.brief()).toContain("Only the merge back is left");
  f.git.merged = true;
  f.die();
  await f.tick();
  expect(f.brief("2")).toContain("phase 2");
  expect(f.workers().map(({ state, target }) => [target, state])).toEqual([["1", "ended"], ["1", "ended"], ["2", "started"]]);
});

test.each(["alpha", undefined])("half-done work goes on in its folder, and the next worker hears about the edits (crew: %p)", async (spec) => {
  const f = await started({ spec });
  f.state.tasks["1"] = 1;
  Object.assign(f.git, { head: FIX, own: 1, status: " M src/a.ts\0?? new\nname.md\0" });
  f.die();
  expect(await f.tick()).toContain(`Ready again: alpha execute 1 · worker not running (no job or process left) · 1 of 2 tasks done · 2 files with unsaved edits in ${f.lane}.`);
  expect(f.sent()).toBe(2);
  expect(f.brief()).toContain("Unsaved edits from an earlier worker: 2 files (src/a.ts, new?name.md)");
});

test("nothing starts in a folder that can't be read, and by itself it is tried again only after a while", async () => {
  const f = await started();
  f.die();
  f.git.code = 128;
  expect(await f.tick()).toContain("can't be read");
  expect(f.sent()).toBe(1);
  f.git.code = 0;
  f.git.offline = true;
  f.deps.place = async () => ({ ok: false, reason: "disk full" });
  expect(await f.tick()).toContain("alpha 1 not launched: disk full");
  f.later(-9);
  await f.pass();
  expect(f.workers().filter(({ state }) => state === "withdrawn")).toHaveLength(2);
  await f.pass();
  expect(f.workers().filter(({ state }) => state === "withdrawn")).toHaveLength(3);
  expect(await f.tick("--no-launch")).toContain("alpha execute 1 came to nothing: disk full.");
});

test("two tries without progress stop the phase and keep others out of its edits", async () => {
  const f = await started();
  f.git.status = " M src/a.ts\0";
  f.die();
  expect(await f.tick()).toContain("1 launched");
  f.die();
  const report = await f.tick();
  expect(report).toContain("Settled: alpha execute 1");
  expect(report).toContain("No progress: alpha execute 1 · 2 tries ended with no new commit or task. Not trying again. Next: crew launch execute alpha 1 --note");
  expect(report).toContain("alpha 2 held · 1 file with unsaved edits of alpha execute 1");
  expect(f.sent()).toBe(2);
});

test("a paused crew closes what ended and starts nothing", async () => {
  const f = await started();
  f.change({ state: "paused" });
  f.die();
  const report = await f.tick();
  expect(report).toContain("Ready again: alpha execute 1");
  expect(report).toContain("Relaunch held (pausing): alpha 1");
  expect(f.workers()).toMatchObject([{ state: "ended", closing: { endHead: expect.any(String), ownCommits: 0 } }]);
  expect(f.sent()).toBe(1);
});

test("what became of a worker is told once, also when somebody else closed it", async () => {
  const f = await started();
  f.die();
  const other = await f.pass();
  expect(other).toMatchObject({ kind: "scheduled", started: [{ title: "alpha execute 1" }], questions: [] });
  // Only something it has to act on wakes the overseer.
  expect(f.heard()?.news).toBeUndefined();
  expect(await f.tick()).toContain("Ready again: alpha execute 1");
  expect(await f.tick()).not.toContain("Ready again");
});

test("a question is shown once, wakes the overseer when somebody else saw it first, and is shown again to the next one", async () => {
  const f = await started();
  f.extra.questions = [{ ...questionDoc({ id: "q1", about: "alpha#2" }), spec: "alpha", version: "v1" }];
  expect(await f.pass()).toMatchObject({ questions: [], pending: [{ id: "q1" }] });
  expect(f.heard()?.news).toBe(true);
  expect(await f.tick()).toContain("Decide: q1");
  expect(f.heard()?.news).toBeUndefined();
  expect(await f.tick()).not.toContain("Decide: q1");
  f.change({ overseer: "somebody-else" });
  expect(await f.tick()).toBe("crew tick: another session took this crew over");
  f.deps.env = { CLAUDE_CODE_SESSION_ID: "somebody-else" };
  f.processes.push({ sessionId: "somebody-else", state: "live" });
  expect(await f.tick()).toContain("Decide: q1");
});

test("the claim of a session that ended goes back, and its idle session leaves Claude's list", async () => {
  const f = await started();
  const claim = (phase: string, sessionId: string, workspace = f.lane) => putClaim(f.crews.hub, f.crews.project, { spec: "alpha", phase, sessionId, workspace, claimedAt: "2026-10-12T20:00:00-07:00" });
  const claimed = () => f.crews.store.read().claims.map(({ phase }) => phase);
  const session = "dead0001-1234-4567-8912-123456789abc";
  claim("1", session);
  claim("2", "ab12cd34-0000-4000-8000-000000000000", "/gone");
  f.jobs.get("dead0001")!.settled = true;
  f.processes[1]!.state = "idle";
  f.processes.push({ sessionId: "ab12cd34-0000-4000-8000-000000000000", state: "idle" });
  await f.tick("--no-launch");
  // It has its claim, so its turn is over and it isn't.
  expect(f.workers()).toMatchObject([{ state: "started" }]);
  expect([claimed(), f.removed]).toEqual([["1", "2"], []]);
  storeReleased(f.crews.hub, f.crews.store.read().claims[0]!, Infinity);
  f.processes.pop();
  const report = await f.tick("--no-launch");
  expect(report).toContain("Settled: alpha execute 2 · its session ended. The phase is free again.");
  expect(claimed()).toEqual([]);
  expect(f.removed).toEqual(["stop dead0001", "rm dead0001"]);
});

test("the claim of a worker that crashed goes back with its place", async () => {
  const f = await started();
  putClaim(f.crews.hub, f.crews.project, { spec: "alpha", phase: "1", sessionId: "dead0001-1234-4567-8912-123456789abc", workspace: f.lane, claimedAt: "2026-10-12T20:00:00-07:00" });
  f.die();
  expect(await f.tick("--no-launch")).not.toContain("The phase is free again");
  expect([f.crews.store.read().claims, f.workers()[0]?.state]).toEqual([[], "ended"]);
});

test("a crew waits for a slot while six workers are at work, and starts as soon as one is free", async () => {
  const f = crew = await crewInHub();
  const busy = (slot: number): Worker => ({ id: "x" + slot, project: "elsewhere", host: "codex", kind: "execute", spec: "other", target: String(slot), title: "other execute " + slot, madeAt: 0, state: "started", slot, session: "codex-t" + slot });
  f.add({ workers: [1, 2, 3, 4, 5, 6].map(busy) });
  const full = await f.tick();
  expect(full).toContain("alpha 1 waits for a slot: every slot is taken or promised to a crew that asked first");
  // They belong to no crew, so nobody else would name them.
  expect(full).toMatch(/Nobody can tell whether the worker on phase 6 of other still runs, and it keeps a slot\. .* crew give-up execute other 6\./);
  expect([f.sent(), f.heard()?.retry]).toEqual([0, true]);
  f.crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map((worker) => worker.slot === 3 ? { ...worker, state: "released", slot: undefined } : worker) } }));
  expect(await f.tick()).toContain("1 launched");
  expect(f.workers().at(-1)).toMatchObject({ spec: "alpha", slot: 3 });
});

test("the crew of the whole board leaves a spec to its own crew, and says when nobody directs that one", async () => {
  const f = crew = await crewInHub({});
  const [board] = f.runs();
  f.add({ runs: [{ ...board!, id: "own", spec: "alpha", overseer: OWN }] });
  expect(await f.tick()).toBe("Tick: 0 closed out · 0 launched · 0 for you");
  f.crews.store.change((all) => ({ ok: true, value: { ...all, runs: all.runs.map((run) => run.id === "own" ? { ...run, overseer: "closed-long-ago" } : run) } }));
  expect(await f.tick()).toContain("Overseen: alpha (no live overseer, 0 workers)");
  expect(f.sent()).toBe(0);
});

test("a crew is finished only with everything done and delivered, and nobody at work", async () => {
  const f = await started();
  f.state.done = ["1", "2"];
  Object.assign(f.git, { merged: true });
  expect(await f.tick()).not.toContain("Finished");
  f.die();
  expect(await f.tick()).toContain("alpha held · ");
  expect(f.runs()).toMatchObject([{ state: "running" }]);
});

test("a delivered crew stays while a worker is out or a question is open", async () => {
  const f = await started();
  const docs = joinedDocs("alpha", ["1", "2"].map((id) => phaseDoc({ id, code: false, tasks: [task({ id: id + ".1", done: true, evidence: "sent" })] })));
  const view = viewOf(docs), plans = planSourceOf({ kind: "read", live: true, view });
  Object.assign(f.extra, { plans, ready: [], states: new Map([["alpha", plans.state({ name: "alpha", dir: f.root })]]) });
  const { run } = f.deps.runner;
  f.deps.runner.run = (argv, options) => argv.includes(RECORD_REF) ? { stdout: `${view.tip.kind === "at" && view.tip.sha}\t${RECORD_REF}`, stderr: "", code: 0 } : run(argv, options);
  const state = async () => { await f.tick(); return f.runs()[0]?.state; };
  expect(await state()).toBe("running");
  // Whoever died after asking asks again.
  for (const _ of ["first", "again"]) expect(askForCrew(["--spec", "alpha", "Who tells the customer?"], f.crews, f.deps)).toContain("Question 1 saved");
  f.die();
  expect(await state()).toBe("running");
  expect(f.workers()).toMatchObject([{ state: "ended" }]);
  answerForCrew(["--spec", "alpha", "1", "Anton does"], f.crews, f.deps);
  expect(await f.tick()).toContain("Finished: alpha");
  expect(f.runs()[0]?.state).toBe("finished");
});

test("a crew with room for two makes both folders at the same time", async () => {
  const f = crew = await crewInHub({ workers: 2 });
  f.extra.ready = ["one", "two"].map((spec) => readyRow({ spec, target: { newWorktree: spec } }));
  f.extra.nodes = undefined;
  const bothAsked = Promise.withResolvers<void>();
  let asked = 0;
  f.deps.place = async () => {
    if (++asked === 2) bothAsked.resolve();
    await bothAsked.promise;
    return { ok: false, reason: "disk full" };
  };
  await f.tick();
  expect(asked).toBe(2);
});

test("a plan that changed is read before its phase starts, and the code accepts exactly what was read", async () => {
  const f = crew = await crewInHub();
  const show = (text: string) => {
    const { world: { plans: _needsGit, ...world }, phaseTasks } = planned([phaseDoc({ id: "11", pr: "A", tasks: [task({ id: "11.1", text })] })]);
    Object.assign(f.extra, world, { phaseTasks, ready: [readyRow({ spec: "alpha", phase: "11", prGroup: "A" })] });
  };
  const asked = async (...flags: string[]) => {
    const text = await f.tick("--no-launch", ...flags);
    return { text, line: /Read before it starts: alpha (.*?)\. A check/.exec(text)?.[1], code: /sound: crew tick alpha --inspected (\w+)/.exec(text)?.[1] ?? "none" };
  };
  show("Build the reader");
  expect((await asked()).line).toBeUndefined();
  show("Check the reader on the live site");
  const first = await asked();
  expect(first.line).toBe("11: 11.1 Check the reader on the live site");
  show("Check the reader after the switch");
  const stale = await asked("--inspected", first.code);
  expect(stale.text).toContain("no longer matches");
  // Another look, or one that nobody reads, accepts nothing.
  await f.pass();
  expect((await asked()).code).toBe(stale.code);
  expect((await asked("--inspected", stale.code)).line).toBeUndefined();
  expect((await asked()).line).toBeUndefined();
});

test("a finished phase is offered once origin can be read, although nobody could tell when its worker ended", async () => {
  const f = await started({ spec: "alpha", needs: ["1"] });
  Object.assign(f.git, { head: FIX, own: 2, offline: true });
  f.state.done = ["1"];
  f.die();
  expect(await f.tick()).toContain("cannot tell whether it reached the shared branch");
  expect(await f.launch("execute", "alpha", "1", "--note", "go")).toContain("cannot tell whether it reached the shared branch");
  expect(f.sent()).toBe(1);
  f.git.offline = false;
  expect(await f.tick()).toContain("1 launched");
  expect(f.brief()).toContain("Only the merge back is left");
});

test("a stray new file of landed work keeps nobody out, and an edited one does", async () => {
  const f = await started();
  f.state.done = ["1"];
  Object.assign(f.git, { head: FIX, own: 1, merged: true, status: " M src/a.ts\0" });
  f.die();
  expect(await f.tick()).toContain("1 file with unsaved edits of alpha execute 1");
  expect(f.sent()).toBe(1);
  f.git.status = "?? notes.txt\0";
  await f.tick();
  expect(f.brief("2")).toContain("notes.txt");
});

test("a worker in a folder that was made again knows that unsaved edits are gone", async () => {
  const f = await started();
  f.state.remade = true;
  f.die();
  await f.tick();
  expect(f.brief()).toContain("This folder was made again from the branch feat/alpha-pr-a. Its commits are here.");
  expect(f.brief()).toContain("Merge origin/feat/alpha-pr-a here before you change anything.");
});

test("the last words of a worker that got nowhere are passed on", async () => {
  const f = await started();
  const { claude } = f.deps.hosts;
  f.deps.hosts.claude = { ...claude, lastWords: async () => "I could not\nfind the file." };
  f.die();
  await f.tick();
  f.die();
  expect(await f.tick()).toContain('Not trying again. Last words: "I could not find the file.".');
});

test("work that can't be prepared gives its slot to the next, and a start without an answer keeps it", async () => {
  const f = crew = await crewInHub({});
  const asked: string[] = [];
  f.extra.ready = ["one", "two"].map((spec) => readyRow({ spec, target: { newWorktree: spec } }));
  f.extra.nodes = undefined;
  f.deps.place = async (spec) => { asked.push(spec); return { ok: false, reason: "disk full" }; };
  await f.tick();
  expect(asked).toEqual(["one", "two"]);
  delete f.extra.ready;
  delete f.extra.nodes;
  const lost = crew = await crewInHub();
  f.cleanup();
  lost.state.lost = true;
  expect(await lost.tick()).toContain("nobody knows yet whether its start arrived");
  expect(await lost.tick()).toContain("0 launched");
  expect(lost.workers()).toMatchObject([{ state: "uncertain", slot: 1 }]);
});

test("a job that got another name is no longer our worker, and nobody stops it", async () => {
  const f = await started();
  const name = "a talk about something else";
  Object.assign(f.jobs.get("dead0001")!, { settled: true, name });
  Object.assign(f.processes[1]!, { state: "idle", name });
  await f.tick("--no-launch");
  expect(f.workers()).toMatchObject([{ state: "ended" }]);
  expect(f.removed).toEqual([]);
});

test("a worker that somebody told to stop before it claimed its phase is not started again", async () => {
  const f = await started();
  const { listNow } = f.deps.hosts.claude;
  f.deps.hosts.claude = claudeIn(() => f.deps, () => {
    const list = listNow!();
    return { ...list, of: (id) => ({ ...list.of(id), followedUp: true as const }) };
  });
  f.die();
  expect(await f.tick()).toContain("told to stop before it claimed the phase");
  await f.tick();
  expect(f.workers().filter(({ target }) => target === "1")).toHaveLength(1);
});

test("a tick starts nobody while workers of the older version still run", async () => {
  const f = crew = await crewInHub();
  f.crews.heldUp = "1 worker of the older version still runs here";
  expect(await f.tick()).toContain("1 worker of the older version still runs here\nTick: 0 closed out · 0 launched");
  expect(f.sent()).toBe(0);
  // Nothing in this clone changes when they end, so the coordinator has to look again by itself.
  expect(f.heard()?.retry).toBeTrue();
  delete f.crews.heldUp;
  expect(await f.tick()).toContain("1 launched");
});

test("the tick of a paused crew says so and names a worker nobody can read", async () => {
  const f = crew = await crewInHub();
  const { id, project } = f.runs()[0]!;
  f.change({ state: "paused" });
  f.add({ workers: [{ id: "c", project, run: id, host: "codex", kind: "execute", spec: "alpha", target: "9", title: "alpha execute 9", madeAt: 1, state: "started", slot: 1, session: "codex-t9", thread: "t9", turn: "t" }] });
  const report = await f.tick();
  expect(report).toContain("This crew is paused, so nothing new starts. When the user wants it to go on: crew resume --spec alpha");
  expect(report).toMatch(/Waiting: alpha execute 9 · .* crew give-up execute alpha 9\./);
  expect(f.sent()).toBe(0);
  expect(f.workers()).toMatchObject([{ state: "started", slot: 1 }]);
});

test("a start that failed never takes the session of the next try for its own", async () => {
  const f = crew = await crewInHub();
  const { run } = f.deps.runner;
  f.deps.runner.run = (argv, options) => argv[1] === "--bg" ? { stdout: "", stderr: "service is down", code: 1 } : run(argv, options);
  expect(await f.tick()).toContain("alpha 1 not launched: claude --bg failed: service is down");
  f.deps.runner.run = run;
  expect(await f.tick()).toContain("1 launched");
  expect(await f.tick()).toContain("0 for you");
  // From here on its row has the full id, and Claude still lists the short one.
  const session = "dead0001-1234-4567-8912-123456789abc";
  await f.session(session).enter("1");
  expect(await f.tick()).toContain("0 for you");
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }, { state: "started", session }]);
  expect(f.workers()[0]?.astray).toBeUndefined();
});

test("work that waits for a folder nobody could read is tried again, although nothing on the board changes", async () => {
  const f = crew = await crewInHub();
  const workspace = { path: "/w/stray", head: "e".repeat(40), branch: "stray", detached: false, locked: false, prunable: false, isMain: false };
  f.extra.incomplete = [{ workspace, kind: "timeout", reason: "git status timed out", specs: [] }];
  await f.pass();
  expect([f.sent(), f.heard()?.retry]).toEqual([0, true]);
  // One that is gone stays so until somebody removes it, which is a change.
  f.extra.incomplete = [{ workspace: { ...workspace, prunable: true }, kind: "missing", reason: "worktree is missing", specs: [] }];
  await f.pass();
  expect([f.sent(), f.heard()?.retry]).toEqual([0, undefined]);
  f.extra.incomplete = [];
  await f.pass();
  expect([f.sent(), f.heard()?.retry]).toEqual([1, undefined]);
});
