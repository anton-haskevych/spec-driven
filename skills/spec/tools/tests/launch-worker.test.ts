import { afterEach, expect, test } from "bun:test";
import type { Worker } from "../crew/rules/crews";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { FIX } from "./lane-world";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });
const newCrew = async (options?: Parameters<typeof crewInHub>[0]) => crew = await crewInHub(options);
const launched = async (options?: Parameters<typeof crewInHub>[0]) => {
  const f = await newCrew(options);
  expect(await f.launch("execute", "alpha", "1")).toEndWith("Launched: background dead0001 · alpha execute 1");
  return f;
};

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

test("nobody is woken without a free slot, its folder or a running crew, and a lost message is not sent twice", async () => {
  const f = await launched();
  f.later();
  f.jobs.get("dead0001")!.settled = true;
  f.die();
  f.change({ state: "paused" });
  expect(await f.message("dead0001", "--resume")).toBe("crew message: this crew is paused");
  f.change({ state: "running" });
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
