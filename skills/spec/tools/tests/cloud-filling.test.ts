import { afterEach, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { roomInCloud, stayLine, whyHere } from "../commands/crew/cloud-filling";
import { crewLauncher } from "../commands/crew/crew-launcher";
import { launchInCloud } from "../commands/crew/launch-in-cloud";
import { RESTART_THEM } from "../commands/crew/cloud-steps";
import { startOrTakeOver } from "../commands/crew/start-crew";
import { closedWork } from "../crew/closed-work";
import { lookIn } from "../crew/last-look";
import { placing } from "../crew/rules/cloud-places";
import type { CrewRun } from "../crew/rules/crews";
import { notesOf } from "../crew/run-notes";
import { specLayout } from "../pr/groups";
import { SETTINGS_FILE } from "../playbook/settings";
import { readyRow, specFixture } from "./board-factories";
import { crewChoices } from "./crew-choices";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { phaseEdges, phaseState } from "./factories";
import { valueOf } from "./hub-fixture";

// A crew that was given a number of cloud workers, through its real picker and its real tick.

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

const ids = ["1", "2", "3", "4", "5"], STAYS = new Set(["1", "2", "3"]);
const phases = ids.map((id) => phaseState({ id, edges: phaseEdges({ declared: true, pr: `L${id}` }), ...(STAYS.has(id) && { cloud: false as const }) }));

function chosen(room: { here: number; cloud: number }) {
  const { node, state } = specFixture("alpha", { phases }), closed = closedWork({ ok: true, value: [] }, []);
  node.specBranch = { cutFrom: "main", shipAlone: [] };
  const world = { layouts: new Map([["alpha", specLayout(state, node.specBranch)]]), nodes: new Map([["alpha", node]]), states: new Map([["alpha", state]]), ready: ids.map((phase) => readyRow({ spec: "alpha", phase })) };
  const places = placing(room, whyHere(world, closed, []));
  const { starts } = crewChoices(world, { spec: "alpha", closed, places });
  return { places: starts.map((name) => `${name} ${places.placeOf({ spec: "alpha", phase: name.split(" ")[1]! })}`), waiting: places.waiting() };
}

test("phases that stay here don't use up the draw of those that can go, and the line says why they wait", () => {
  const { places, waiting } = chosen({ here: 1, cloud: 2 });
  expect(places).toEqual(["alpha 1 here", "alpha 4 cloud", "alpha 5 cloud"]);
  const run = { workers: 1, spec: "alpha" } as CrewRun;
  expect(stayLine(waiting, run)).toBe("Waits for a worker here, because the crew doesn't send it to the cloud by itself: alpha 2 (its file says cloud: false), alpha 3 (its file says cloud: false)");
  expect(stayLine(chosen({ here: 0, cloud: 2 }).waiting, { ...run, workers: 0 })).toEndWith("To run them here: crew start --spec alpha --workers 1");
});

test("a check goes to the cloud like code, and setup takes a place here or waits for one with its reason", () => {
  const at = phases.findIndex(({ id }) => id === "4"), code = phases[at]!;
  try {
    phases[at] = phaseState({ id: "4", code: false, work: "check" });
    expect(chosen({ here: 0, cloud: 2 }).places).toEqual(["alpha 4 cloud", "alpha 5 cloud"]);
    phases[at] = phaseState({ id: "4", code: false, work: "setup" });
    expect(chosen({ here: 4, cloud: 2 }).places).toContain("alpha 4 here");
    expect(chosen({ here: 0, cloud: 2 })).toMatchObject({ places: ["alpha 5 cloud"], waiting: expect.arrayContaining([{ work: { spec: "alpha", phase: "4" }, why: "it is setup, which goes to the cloud only when somebody names it" }]) });
    // Nobody here would take these either, so nobody is asked for a worker.
    for (const idle of [phaseState({ id: "4", code: false, work: "ask" }), phaseState({ id: "4", code: false }), phaseState({ id: "4", code: false, work: "check", edges: phaseEdges({ declared: true, needsMerged: ["9"] }) })]) {
      phases[at] = idle;
      const { places, waiting } = chosen({ here: 0, cloud: 2 });
      expect([...places, ...waiting.map(({ work }) => work.phase)].join()).not.toContain("4");
    }
  } finally { phases[at] = code; }
});

const HOUR = 3_600_000;

async function withNumber(cloudWorkers: number, usedPercent: number) {
  const f = crew = await crewInHub(), home = join(f.root, "claude");
  mkdirSync(home, { recursive: true });
  f.deps.claudeHome = home;
  const uses = (percent: number) => f.tree.write("claude/.claude.json", JSON.stringify({ cachedUsageUtilization: { fetchedAtMs: f.now() - HOUR, utilization: { seven_day: { utilization: percent } } } }));
  uses(usedPercent);
  f.change({ cloudWorkers });
  return { ...f, uses };
}

test("a pause after the writer check prevents placement, issue and usage refresh", async () => {
  const f = crew = await crewInHub();
  const { crews, root, deps } = f, { store } = crews, { change } = store;
  const workers = crewLauncher(crews, root, deps, { toldTo: () => ({ hold: false, notes: [] }), objection: async () => undefined }), run = f.runs()[0]!;
  const start = { id: "1234abcd-1", run: run.id, project: crews.project, host: "claude", kind: "execute", spec: "alpha",
    target: "1", title: "alpha execute 1", sender: workers.me, previous: undefined, cloud: true } as const;
  const calls: string[] = [];
  workers.place = async () => { calls.push("place"); return { ok: false, reason: "unexpected" }; };
  deps.hosts["claude-cloud"] = { ...deps.hosts["claude-cloud"], start: async () => {
    calls.push("start");
    return { kind: "not-started", reason: "unexpected" };
  } };
  deps.asyncRunner = { run: async () => { calls.push("usage"); return { code: 1, stdout: "", stderr: "" }; } };
  store.change = edit => {
    store.change = change;
    f.change({ state: "paused" });
    return change(edit);
  };
  const result = await launchInCloud({ root, crews, deps, by: run.overseer!, workers, start });
  expect(result).toBe(RESTART_THEM + "\ncrew launch: this crew is paused");
  expect(store.read()).toMatchObject({ workers: [], claims: [], queue: { places: [] } });
  expect(calls).toEqual([]);
});

test("from 90% of the week there is no room in the cloud, below it there is", async () => {
  const f = await withNumber(3, 89), room = () => roomInCloud(f.workers(), f.runs()[0]!, f.deps, f.crews.hub);
  expect(room()).toEqual({ free: 3 });
  f.uses(90);
  expect(room()).toMatchObject({ free: 0 });
});

test("near the limit the work starts here, the overseer reads why, and the wait ends when there is room again", async () => {
  const f = await withNumber(2, 95);
  const said = await f.tick();
  expect(said).toContain("90% or more of the weekly Claude limit is used, so nothing new starts in the cloud by itself");
  expect(f.workers()).toMatchObject([{ target: "1", state: "started", slot: 1 }]);
  expect(lookIn(valueOf(notesOf(f.crews.hub, f.runs()[0]!.id)).seen)?.cloudHeld).toBeTrue();
  mkdirSync(join(f.common, "spec-board"), { recursive: true });
  f.uses(20);
  expect(await f.wait()).toContain("New workers can go to the cloud again");
});

test("what can't go to the cloud starts here with the next tick, and stops nobody with an older plugin", async () => {
  const f = await withNumber(1, 10);
  expect(await f.tick()).toContain("alpha 1 did not start in the cloud: this project has no cloud setup yet");
  await f.pass();
  expect(f.workers().map(({ target, state, cloud }) => [target, state, cloud !== undefined])).toEqual([["1", "withdrawn", true], ["1", "started", false]]);
  expect(f.crews.hub.db.query("SELECT value FROM meta WHERE key = 'min_writer'").get()).toEqual({ value: "2" });
});

test("a crew without a number says and starts, tick by tick, what one does that was told zero", async () => {
  const played = async (cloudWorkers?: number) => {
    const f = await crewInHub();
    if (cloudWorkers !== undefined) f.change({ cloudWorkers });
    const said: unknown[] = [];
    const look = async (tick: Promise<unknown>) => { said.push(await tick, f.workers().map(({ id: _, sender: __, run: ___, cwd: ____, ...row }) => row)); };
    await look(f.tick());
    await look(f.pass().then(({ kind }) => kind));
    f.git.own = 1;
    f.die();
    await look(f.tick());
    Object.assign(f.state, { done: ["1"] });
    f.die();
    await look(f.tick());
    await look(f.tick());
    f.cleanup();
    return JSON.stringify(said).replaceAll(f.root, "ROOT").replaceAll(/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/g, "ID");
  };
  const never = await played();
  expect(await played(0)).toBe(never);
  expect(never).not.toMatch(/cloud/i);
});

test("the number is refused without a cloud setup, except zero, and a crew that has it shows it", async () => {
  const f = crew = await crewInHub(), start = (n: string) => startOrTakeOver(f.root, ["--spec", "alpha", "--cloud-workers", n], f.crews, f.deps);
  expect(await start("4")).toMatch(/^crew start: this project has no cloud setup yet \(.*\), so nothing was changed\./);
  expect(f.runs()[0]?.cloudWorkers).toBeUndefined();
  f.tree.write(SETTINGS_FILE, "---\ncloud:\n  ready: setup.sh\n---\n");
  f.tree.write("setup.sh", "bun install\n");
  expect(await start("4")).toContain("4 cloud workers · Claude Code (cloud)");
  expect(await startOrTakeOver(f.root, ["--spec", "alpha"], f.crews, f.deps)).toContain("4 cloud workers · Claude Code (cloud)");
  expect(await start("0")).toContain("refills off");
  expect(await start("many")).toStartWith("usage:");
});
