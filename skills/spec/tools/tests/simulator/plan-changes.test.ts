import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import * as fc from "fast-check";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hub } from "../../hub/open";
import { hubFolder } from "../hub-fixture";
import { withSettings } from "../tree";
import { planChanges, REVISIONS, type PlanChanges } from "./plan-changes";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";
import { PHASES, SPECS, TASKS, type Trouble } from "./shared-origin";
import { SESSIONS } from "./two-people";

const who = fc.constantFrom(...SESSIONS), at = fc.record({ spec: fc.constantFrom("alpha" as const, ...SPECS), phase: fc.constantFrom("1" as const, ...PHASES) });
const step = fc.oneof(
  { weight: 5, arbitrary: fc.record({ does: fc.constant("looks at" as const), who, at, what: fc.constantFrom(...REVISIONS) }) },
  { weight: 6, arbitrary: fc.record({ does: fc.constant("applies" as const), who, back: fc.constantFrom(0, 0, 0, 1, 2) }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("ticks" as const), who, at, task: fc.constantFrom(...TASKS) }) },
  { weight: 4, arbitrary: fc.record({ does: fc.constantFrom("adds" as const, "renames" as const), who, at }) },
  { weight: 10, arbitrary: fc.record({ does: fc.constant("goes on" as const), which: fc.nat(5) }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constantFrom("reads" as const, "line" as const, "describes" as const), who }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant("forgets the board" as const), who }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("trouble" as const), trouble: fc.constantFrom<Trouble>("lost", "late", "dies") }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("late pushes arrive" as const) }) },
);
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;

async function play(world: PlanChanges, step: Step): Promise<unknown> {
  switch (step.does) {
    case "looks at": return world.looksAt(step.who, step.what, step.at);
    case "applies": return world.applies(step.who, step.back);
    case "ticks": return world.ticks(step.who, step.at, step.task);
    case "adds": return world.adds(step.who, step.at);
    case "renames": return world.renames(step.who, step.at);
    case "describes": return world.describes(step.who);
    case "goes on": return world.jobs.advance(world.jobs.waiting()[step.which % Math.max(1, world.jobs.waiting().length)]?.id ?? "");
    case "reads": return world.computers[step.who.on].look();
    case "line": { const { line } = world.computers[step.who.on]; return void (line.offline = !line.offline); }
    case "forgets the board": return world.forgets(step.who);
    case "trouble": return void (world.origin.trouble.board = step.trouble);
    case "late pushes arrive": return world.origin.arrive();
  }
}

let homes: ReturnType<typeof hubFolder>[] = [], hubs: readonly [Hub, Hub], runs = 0;
beforeAll(() => {
  homes = [hubFolder(), hubFolder()];
  hubs = [homes[0]!.open(), homes[1]!.open()];
  mkdirSync(join(homes[0]!.root, "docs/specs/_playbook"), { recursive: true });
  withSettings({ write: (path, text) => writeFileSync(join(homes[0]!.root, path), text) });
});
afterAll(() => {
  setSystemTime();
  for (const home of homes) home[Symbol.dispose]();
});

async function started() {
  const world = planChanges(hubs, homes[0]!.root, `plans-${++runs}`);
  await look(world);
  world.follow();
  return world;
}

async function look(world: PlanChanges) {
  world.pass(61_000);
  for (const computer of world.computers) await computer.look();
  await world.letRun();
}

async function calm(world: PlanChanges): Promise<string[]> {
  world.origin.trouble.board = undefined;
  world.origin.arrive();
  for (const { line } of world.computers) line.offline = false;
  await world.letRun();
  for (let n = 0; n < 3; n++) await look(world);
  return [...world.wrongNow(), ...world.wrongAtTheEnd()];
}

test("whatever two people change in two plans, each task and each new phase is there once, and both hear of what was replaced", async () => {
  let landed = 0, clashes = 0;
  await holdsInEveryOrder(fc.array(step, { minLength: 8, maxLength: 40, size: "max" }), async (steps) => {
    const world = await started();
    for (const each of steps) {
      await play(world, each);
      expect(world.wrongNow()).toEqual([]);
    }
    expect(await calm(world)).toEqual([]);
    landed += world.origin.markers().filter((marker) => marker.startsWith("revision-")).length;
    clashes += world.clashes();
  }, sameOrdersEveryTime ? 40 : 150);
  // Without these a green run says nothing.
  if (sameOrdersEveryTime) expect([landed > 40, clashes > 1], `${landed} revisions, ${clashes} clashes`).toEqual([true, true]);
}, LONG_SEARCH_MS);

const [ANTON, other, TARAS] = SESSIONS, ALPHA = { spec: "alpha", phase: "1" } as const;

test("a tick between the look, the save and the arrival leaves its task where it is, and the rest still moves", async () => {
  for (const isSaved of [false, true]) {
    const world = await started(), [mac] = world.computers;
    mac.line.offline = isSaved;
    world.looksAt(ANTON, "moves a task to the other spec", ALPHA);
    world.looksAt(other, "retires a phase", ALPHA);
    if (isSaved) await world.applies(other);
    world.ticks(TARAS, { spec: "alpha", phase: "2" }, "1");
    await world.letRun();
    if (!isSaved) { await look(world); await world.applies(other); }
    expect(await calm(world)).toEqual([]);
    expect([world.origin.markers().length, world.displaced()]).toEqual([2, []]);
  }
});

test.each(["lost", "late", "dies"] as const)("the same command before, after and beside a push whose answer never came makes one change (%s)", async (trouble) => {
  const world = await started();
  world.looksAt(ANTON, "adds a task", ALPHA);
  world.origin.trouble.board = trouble;
  expect(await world.applies(ANTON)).toStartWith("plan: saved.");
  expect(await world.applies(other)).toStartWith("plan: already saved here.");
  await world.applies(TARAS);
  await world.letRun();
  await world.applies(TARAS);
  expect(await calm(world)).toEqual([]);
  // Somebody else changed the plan in between, so it no longer looks like the preview.
  world.adds(TARAS, ALPHA);
  await look(world);
  for (const who of SESSIONS) expect(await world.applies(who)).toStartWith("plan: already on the board at ");
  expect(await calm(world)).toEqual([]);
  expect(world.origin.markers()).toHaveLength(2);
});

test("the answer was lost and the board is read again from nothing: its author still hears what the change replaced", async () => {
  const world = await started(), [mac] = world.computers;
  world.looksAt(ANTON, "renames", ALPHA);
  mac.line.offline = true;
  await world.applies(ANTON);
  world.renames(TARAS, ALPHA);
  await world.letRun();
  mac.line.offline = false;
  world.origin.trouble.board = "dies";
  await look(world);
  world.forgets(ANTON);
  expect(await calm(world)).toEqual([]);
  expect([world.clashes(), world.heard("a")]).toEqual([1, 1]);
});

test("nobody hears about their own change that they made after the look", async () => {
  const world = await started();
  world.looksAt(ANTON, "renames", ALPHA);
  world.renames(ANTON, ALPHA);
  await world.letRun();
  await world.applies(ANTON);
  expect(await calm(world)).toEqual([]);
  expect([world.origin.markers().length, world.heard("a")]).toEqual([2, 0]);
});

// In the second case both also move the same task away, so the later one is refused before anybody looks at its number.
test.each(["moves a task and adds a phase", "all of it"] as const)("two people add a phase at the same time: the first has the number, and what the other one says about theirs stays off it (%s)", async (what) => {
  const world = await started();
  for (const who of [ANTON, TARAS]) {
    world.computers[who.on].line.offline = true;
    world.looksAt(who, what, ALPHA);
    await world.applies(who);
    world.describes(who);
  }
  expect(await calm(world)).toEqual([]);
  expect([world.origin.markers().length, world.displaced().map(({ command }) => command)]).toEqual([2, ["revise", "setWork"]]);
});
