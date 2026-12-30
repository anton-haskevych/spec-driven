import { afterEach, expect, test } from "bun:test";
import { RECORD_REF } from "../record/layout";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { FIX } from "./lane-world";

// One setup or check phase from the crew's pick to its end, up to `claude --bg`. Phase 2 is code and needs it.

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });
const SPEC_CREW = { spec: "alpha", needs: ["1"] }, BOARD_CREW = { needs: ["1"] };
const newCrew = async (options: Parameters<typeof crewInHub>[0]) => crew = await crewInHub(options);

test.each([["with a shared branch", SPEC_CREW], ["without one", BOARD_CREW]] as const)("a check starts by itself in its own folder, and the end says what it saw, %s", async (_, given) => {
  const f = await newCrew({ ...given, work: "check" });
  expect(await f.tick()).toContain("Launched: background dead0001 · alpha execute 1");
  expect(f.workers()).toMatchObject([{ state: "started", target: "1", branch: "work/alpha/1", launch: { work: "check" } }]);
  expect(f.brief()).toContain("Own branch: work/alpha/1.");
  expect(f.brief()).not.toMatch(/Spec branch:|Ship mode/);
  f.state.done = ["1"];
  f.git.extra = ["docs/specs/alpha/research/seen.md", "scripts/look.ts"];
  f.die();
  expect(await f.tick()).toContain("alpha 1 finished · 2026-12-29 looked at 1 · 2026-12-29 looked at 2 · 1 file stays on work/alpha/1 and doesn't ship: scripts/look.ts. Next: add a code phase to keep it");
  // The code that needs it is next.
  expect(f.workers().at(-1)?.target).toBe("2");
});

test("a setup worker is told, stopped, told again and goes on in its folder like any other", async () => {
  const f = await newCrew({ ...SPEC_CREW, work: "setup" });
  await f.tick();
  expect(await f.message("dead0001")).toBe('Not sent. dead0001 still has its session → SendMessage "alpha execute 1"');
  f.state.tasks = { "1": 1 };
  f.later();
  f.jobs.get("dead0001")!.settled = true;
  f.die();
  expect(await f.message("dead0001", "--resume")).toBe("dead0001 has the message and works again");
  f.processes.length = 1;
  expect(await f.tick()).toContain("Ready again: alpha execute 1 · worker");
  expect(f.workers()).toMatchObject([{ target: "1", state: "ended" }, { target: "1", state: "started", launch: { work: "setup" } }]);
});

test("one that died between its last tick and finish is started once more, only to finish, and what needs it waits", async () => {
  const f = await newCrew({ ...SPEC_CREW, work: "setup", workers: 2 });
  f.tree.write("docs/specs/_playbook/settings.md", "---\ndocs: main\n---\n");
  await f.tick();
  f.state.done = ["1"];
  Object.assign(f.git, { left: true, status: "?? docs/specs/alpha/research/account.md\0" });
  f.crewFolder();
  f.die();
  expect(await f.tick()).toContain("Ready again: alpha execute 1 · worker not running (no job or process left) · every task is done, but its documents are not on main or its branch is not on origin. The next worker only finishes");
  expect(f.workers().map(({ target, state, launch }) => [target, state, launch?.mergeBack])).toEqual([["1", "ended", undefined], ["1", "started", true]]);
  expect(f.brief()).toContain("Only finishing is left.");
  expect(f.brief()).not.toContain("merge-back alpha");
  // Its documents are on main now, and cleanup took the folder.
  Object.assign(f.git, { left: false, status: "" });
  f.crewFolder("gone");
  f.die();
  expect(await f.tick()).toContain("alpha 1 finished · ");
  // The code that needs it is next.
  expect(f.workers().at(-1)?.target).toBe("2");
});

test("a crew of one spec doesn't end while a setup phase is ready, though all code is delivered", async () => {
  const f = await newCrew({ ...SPEC_CREW, needs: [], work: "setup" });
  f.state.done = ["2"];
  await f.tick();
  expect(f.runs()[0]?.state).toBe("running");
  expect(f.workers()).toMatchObject([{ target: "1", state: "started" }]);
});

test("a crew of one spec stays for a release check that has to be named, and goes on with it after a break", async () => {
  const f = await newCrew({ ...SPEC_CREW, needs: [], work: "check" });
  f.state.done = ["2"];
  f.state.released = true;
  f.git.merged = true;
  expect(await f.tick()).toContain("Release check: alpha 1 can be verified now. Next: crew launch execute alpha 1");
  expect([f.runs()[0]?.state, f.workers()]).toEqual(["running", []]);
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched: background dead0001");
  f.later();
  f.die();
  expect(await f.tick()).toContain("Launched: background dead0002");
  expect(f.runs()[0]?.state).toBe("running");
});

test("setup and checks named for the cloud are refused with the reason, and nothing is noted about them", async () => {
  const f = await newCrew({ ...SPEC_CREW, work: "check" });
  expect(await f.launch("execute", "alpha", "1", "--cloud")).toBe("crew launch: alpha 1 held · the cloud takes no check phase yet. Next: crew launch execute alpha 1, without --cloud");
  expect(f.workers()).toEqual([]);
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched: background dead0001");
});

test("a babysitter on the final PR holds code of its group, and no check beside it", async () => {
  const f = await newCrew({ ...SPEC_CREW, needs: [], work: "check", workers: 2 });
  const { place } = f.deps;
  f.deps.place = async () => ({ ok: true, value: { kind: "found", branch: "feat/alpha", path: f.root } });
  expect(await f.launch("babysit", "alpha", "default")).toContain("Launched");
  f.deps.place = place;
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched");
});

test("whoever goes on is told to look first, and after two tries the crew stops with the last note", async () => {
  const f = await newCrew({ ...SPEC_CREW, work: "setup" });
  await f.tick();
  expect(f.brief()).not.toContain("before you and ended");
  // The commit is the note's.
  Object.assign(f.git, { head: FIX, own: 1 });
  f.state.note = "Sending the test email to a@example.com.\nCheck: the outbox of the staging account.";
  f.die();
  expect(await f.tick()).toContain("Ready again: alpha execute 1");
  expect(f.brief()).toContain("Somebody worked on phase 1 before you and ended. Look before you change anything outside Git, with or without a hand-off note");
  f.die();
  const stopped = 'No progress: alpha execute 1 · 2 tries ended without a finished task. Not trying again. Its note says: "Sending the test email to a@example.com. Check: the outbox of the staging account.". Next: crew launch execute alpha 1 --note "<what to change>"';
  expect(await f.tick()).toContain(stopped);
  expect(f.sent()).toBe(2);
  expect(await f.launch("execute", "alpha", "1")).toContain(stopped);
  expect(await f.launch("execute", "alpha", "1", "--note", "Use the other account")).toContain("Launched: background dead0003");
});

test("one that only finishes hears of no look, and its two tries are named for what they are", async () => {
  const f = await newCrew({ ...SPEC_CREW, work: "setup" });
  f.tree.write("docs/specs/_playbook/settings.md", "---\ndocs: main\n---\n");
  await f.tick();
  f.state.done = ["1"];
  Object.assign(f.git, { left: true, status: "?? docs/specs/alpha/research/account.md\0" });
  f.crewFolder();
  for (const _ of ["the worker", "the first to finish"]) {
    f.die();
    await f.tick();
  }
  expect(f.brief()).not.toContain("before you and ended");
  f.die();
  expect(await f.tick()).toContain("No progress: alpha execute 1 · 2 tries ended before its finished work was on origin.");
});

test("a crew that has nothing else left ends and still says why it stopped", async () => {
  const f = await newCrew({ ...SPEC_CREW, needs: [], work: "setup" });
  f.state.done = ["2"];
  f.state.note = "The account is locked.";
  const { run } = f.deps.runner;
  f.deps.runner.run = (argv, given) => argv.includes("ls-remote") ? { stdout: `t1\t${RECORD_REF}\n`, stderr: "", code: 0 } : run(argv, given);
  f.state.released = true;
  f.git.merged = true;
  await f.launch("execute", "alpha", "1");
  f.die();
  await f.tick();
  f.die();
  await f.pass();
  expect(f.runs()[0]?.state).toBe("running");
  const report = await f.tick();
  expect(report).toContain("Finished: alpha delivered");
  expect(report).toContain('Its note says: "The account is locked.". Next: crew start --spec alpha, then crew launch execute alpha 1 --note');
});
