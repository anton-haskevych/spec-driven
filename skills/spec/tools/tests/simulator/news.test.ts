import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import * as fc from "fast-check";
import { mkdirSync } from "node:fs";
import { createTree, withSettings } from "../tree";
import { LISTENING, listeningSessions, OTHERS, STATUSES, TERMS, type Change, type ListeningSessions, type LookEnds } from "./listening-sessions";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";
import { MOMENTS, type Moment } from "./told-the-news";

const session = fc.constantFrom(...LISTENING), by = fc.constantFrom(...OTHERS), phase = fc.constantFrom("1", "2"), n = fc.constantFrom("1", "2");
const step = fc.oneof(
  { weight: 5, arbitrary: fc.record({ does: fc.constant("opens" as const), session, phase: fc.option(phase, { nil: undefined }) }) },
  { weight: 10, arbitrary: fc.record({ does: fc.constant("hook" as const), session }) },
  { weight: 5, arbitrary: fc.record({ does: fc.constant("hook dies" as const), session }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("takes" as const), session, phase, over: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant("releases" as const), session }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("saves" as const), session, phase, what: fc.constantFrom("rewords" as const, "adds" as const, "ticks" as const), n }) },
  { weight: 10, arbitrary: fc.record({ does: fc.constant("changes" as const), by, spec: fc.constantFrom("alpha", "beta", "gamma"), phase, what: fc.constantFrom<Change>("rewords", "adds", "finishes", "finishes", "merges", "deploys", ...TERMS) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("answers" as const), by, phase, n }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("sets the status" as const), by, spec: fc.constantFrom("alpha", "gamma"), status: fc.constantFrom(...STATUSES) }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant("takes over" as const), by, phase }) },
  { weight: 8, arbitrary: fc.record({ does: fc.constant("look" as const), ends: fc.constantFrom<LookEnds>("well", "well", "in the middle", "without the claims") }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant("main" as const) }) },
  { weight: 12, arbitrary: fc.record({ does: fc.constant("goes on" as const), which: fc.nat(5) }) },
  { weight: 4, arbitrary: fc.record({ does: fc.constant("all go on" as const) }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant("rebuild" as const) }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant("old events go" as const) }) },
);
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;

function play(world: ListeningSessions, step: Step): unknown {
  switch (step.does) {
    case "opens": return world.opens(step.session, step.phase);
    case "hook": return world.hook(step.session);
    case "hook dies": return world.hookDies(step.session);
    case "takes": return world.take(step.session, step.phase, step.over);
    case "releases": return world.release(step.session);
    case "saves": return world.saves(step.session, step.phase, step.what, step.n);
    case "changes": return world.changes(step.by, step.spec, step.spec === "gamma" ? "1" : step.phase, step.what);
    case "answers": return world.answers(step.by, step.phase, `q${step.phase}${step.n}`);
    case "sets the status": return world.setsStatus(step.by, step.spec, step.status);
    case "takes over": return world.takesOver(step.by, step.phase);
    case "look": return world.look(step.ends);
    case "main": return world.readsMain();
    case "goes on": return world.jobs.advance(world.jobs.waiting()[step.which % Math.max(1, world.jobs.waiting().length)]?.id ?? "");
    case "all go on": return world.letRun();
    case "rebuild": return world.rebuild();
    case "old events go": return world.oldEventsGo();
  }
}

const tree = createTree("listening-");
beforeAll(() => {
  mkdirSync(`${tree.root}/docs/specs/_playbook`, { recursive: true });
  withSettings(tree);
});
afterAll(() => {
  setSystemTime();
  tree.cleanup();
});

// `isFirst`: the project was never used here, so nobody has read main's documents when the sessions start.
async function started({ reached, isFirst = false }: { reached?: Set<Moment>; isFirst?: boolean } = {}) {
  const world = listeningSessions(tree.root, reached);
  await looks(world);
  if (!isFirst) world.readsMain();
  for (const session of LISTENING) await world.opens(session);
  await world.letRun();
  return world;
}

async function calm(world: ListeningSessions) {
  await world.letRun();
  for (let round = 0; round < 3; round++) {
    world.pass(61_000);
    await looks(world);
    world.readsMain();
  }
  for (const session of LISTENING) {
    await world.hook(session);
    await world.letRun();
  }
}

test("every session is told what concerns it, once it is so, and nothing that isn't so", async () => {
  const reached = new Set<Moment>();
  const story = fc.record({ isFirst: fc.boolean(), steps: fc.array(step, { minLength: 5, maxLength: 50, size: "max" }) });
  await holdsInEveryOrder(story, async ({ isFirst, steps }) => {
    using world = await started({ reached, isFirst });
    for (const each of steps) {
      await play(world, each);
      expect(world.told.wrong).toEqual([]);
    }
    await calm(world);
    expect(world.wrongAtTheEnd()).toEqual([]);
  }, sameOrdersEveryTime ? 60 : 200);
  if (sameOrdersEveryTime) expect([...reached].sort()).toEqual([...MOMENTS].sort());
}, LONG_SEARCH_MS);

const [ME] = LISTENING;

async function looks(world: ListeningSessions, ends?: LookEnds) {
  await world.look(ends);
  await world.letRun();
}

// What its next hook prints, line by line.
async function hears(world: ListeningSessions) {
  await world.hook(ME);
  await world.letRun();
  return [...world.told.lines.splice(0), ...world.told.wrong];
}

test("a session hears each time that its phase was taken, also before a hook of it saved that it had it", async () => {
  using world = await started();
  const isTaken = [expect.stringContaining("taras took phase 1 of alpha")];
  await world.take(ME, "1", false);
  expect(await hears(world)).toEqual([]);
  world.takesOver("taras", "1");
  await looks(world);
  expect(await hears(world)).toEqual(isTaken);
  await world.take(ME, "1", true);
  await world.letRun();
  world.takesOver("taras", "1");
  await looks(world);
  expect(await hears(world), "it had the phase again for a moment").toEqual(isTaken);
  await world.take(ME, "1", true);
  await world.letRun();
  world.takesOver("taras", "1");
  world.takesOver("taras", "1");
  await looks(world);
  expect(await hears(world), "it was taken and given back").toEqual([expect.stringContaining("Nobody holds phase 1 of alpha any more.")]);
});

test("whoever gives back a phase that was taken over and left meanwhile reads that they don't have it any more, and nothing after that", async () => {
  using world = await started();
  await world.take(ME, "2", false);
  await world.letRun();
  world.takesOver("vera", "2");
  world.takesOver("vera", "2");
  await looks(world);
  await world.release(ME);
  world.takesOver("taras", "2");
  await calm(world);
  expect([world.told.lines, world.wrongAtTheEnd()]).toEqual([[], []]);
});

test("after a rebuild nothing is told until the project, the board, the claims and main's documents are there again", async () => {
  using world = await started();
  await world.take(ME, "1", false);
  world.changes("taras", "gamma", "1", "finishes");
  await looks(world);
  expect(await hears(world)).toEqual(["gamma is finished. The spec alpha waited for it."]);
  world.changes("taras", "gamma", "1", "adds");
  world.rebuild();
  expect(await hears(world), "nobody knows the project").toEqual([]);
  await looks(world, "without the claims");
  world.readsMain();
  expect(await hears(world), "nobody knows who has the phase").toEqual([]);
  world.rebuild();
  await looks(world);
  expect(await hears(world), "nobody knows what the spec needs").toEqual([]);
  world.readsMain();
  expect(await hears(world)).toEqual(["gamma is open. The spec alpha waits until it is finished."]);
});

test("when the events are gone that say who it was, a change of somebody else is not taken for its own", async () => {
  using world = await started();
  world.changes("taras", "alpha", "1", "rewords");
  await looks(world);
  world.oldEventsGo();
  world.saves(ME, "1", "adds", "1");
  await world.letRun();
  await looks(world);
  expect(await hears(world)).toEqual([expect.stringContaining("1.1 reworded")]);
});

test.each([...TERMS])("after an older version wrote what a session heard, the next hook says nothing and a change after it is told: %s", async (what) => {
  using world = await started();
  world.olderVersionWrites(ME);
  expect(await hears(world)).toEqual([]);
  world.changes("taras", "alpha", "1", what);
  await looks(world);
  expect(await hears(world)).toEqual([expect.stringMatching(/^taras changed phase 1 of alpha: phase 1 /)]);
});

test("a reason on a phase it waits for is told, also when that phase waits for nothing", async () => {
  using world = await started();
  world.changes("taras", "beta", "1", "gives a reason");
  await looks(world);
  expect(await hears(world)).toEqual(["taras changed phase 1 of beta: phase 1 now why 8 words 1. Phase 1 of alpha waits for it."]);
});

test("a competing close tells the author where their refused tick was kept", async () => {
  using world = await started();
  world.changes("taras", "alpha", "1", "finishes");
  await world.look("well");
  world.saves(ME, "1", "ticks", "1");
  world.answers("taras", "1", "q11");
  await calm(world);
  expect(world.told.lines).toContainEqual(expect.stringMatching(/^Your tick on alpha 1\.1 is not on the board: .*record status/));
  expect(world.wrongAtTheEnd()).toEqual([]);
});

test("a session hears whose words its own replaced when it had not seen them, and what they were", async () => {
  using world = await started();
  world.changes("taras", "alpha", "1", "rewords");
  world.saves(ME, "1", "rewords", "1");
  await calm(world);
  expect(world.told.lines).toContain("Your change to task 1.1 in phase 1 of alpha replaced taras's. Theirs was: \"words 1\"");
  expect(world.wrongAtTheEnd()).toEqual([]);
});
