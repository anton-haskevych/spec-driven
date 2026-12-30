import { expect, test } from "bun:test";
import type { Worker } from "../../crew/rules/crews";
import { act, apply, events, type Event } from "./events";
import { crewsThatFill, FILLING_MOMENTS, fillingEvents, unfilled, withFilling, withMorePhases, type FillingEvent } from "./filling";
import { computer } from "./computer";
import { play } from "./play";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";
import { ALPHA, BETA } from "./story";

// A crew keeps the number of cloud workers busy that a person gave it, and one without a number is what it was.

const tick = (world: ReturnType<typeof computer>) => apply(world, { what: "whole tick", crew: ALPHA });
const running = (world: ReturnType<typeof computer>) => world.store.read().workers.filter(({ state }) => state === "started").map(({ target, cloud }) => `${target} ${cloud ? "there" : "here"}`).sort();

test("two in the cloud come on top of the workers here, and what says cloud: false stays here", async () => {
  const world = crewsThatFill({ alpha: 2 });
  await tick(world);
  expect(running(world)).toEqual(["1 there", "2 there", "3 here", "4 here"]);
  expect(world.violations).toEqual([]);
});

test("no more cloud today: those there finish, the next phase starts here", async () => {
  const world = crewsThatFill({ alpha: 1 });
  await tick(world);
  world.editRun(ALPHA, (run) => ({ ok: true, value: { ...run, cloudWorkers: 0 } }));
  world.cloud.act(world.hosts.sessions.find(({ host }) => host === "claude-cloud")!, "finishes");
  await tick(world);
  await tick(world);
  expect(world.store.read().workers.filter(({ cloud }) => cloud).map(({ target, state }) => `${target} ${state}`)).toEqual(["1 ended"]);
  expect(running(world)).toContain("5 here");
});

test.each([/^read the board again/, /^start .* in the cloud$/])("no more cloud today, said while a start is prepared (%s): nobody is sent", async (until) => {
  const world = crewsThatFill({ alpha: 1 }), job = await world.tick(ALPHA);
  while (job.state === "waiting" && !until.test(job.call)) await world.jobs.advance(job.id);
  world.editRun(ALPHA, (run) => ({ ok: true, value: { ...run, cloudWorkers: 0 } }));
  await world.jobs.finish(job.id);
  expect(world.store.read().workers.filter(({ cloud }) => cloud)).toMatchObject([{ state: "withdrawn", leftWhy: "this crew keeps 0 workers in the cloud by itself" }]);
  expect(world.hosts.sessions.filter(({ host }) => host === "claude-cloud")).toEqual([]);
});

test("near the weekly limit nothing goes there by itself, and the work starts here", async () => {
  const world = crewsThatFill({ alpha: 2 });
  world.cloud.isLimitNear = true;
  await tick(world);
  expect(running(world)).toEqual(["1 here", "2 here", "3 here", "4 here"]);
});

test("a cloud that refuses every start holds nothing up: each phase starts here as soon as there is a place", async () => {
  const world = crewsThatFill({ alpha: 3 });
  world.cloud.refusesStarts = true;
  for (let rounds = 0; rounds < 12; rounds++) {
    await tick(world);
    for (const session of world.hosts.sessions.filter(world.hosts.alive)) act(world, session, "finishes");
    await apply(world, { what: "wait", seconds: 130 });
  }
  expect(world.plan.filter(({ spec, done }) => spec === "alpha" && !done)).toEqual([]);
  expect(world.store.read().claims.filter(({ spec }) => spec === "alpha")).toEqual([]);
});

test("with every slot of the computer taken by others, the cloud still fills", async () => {
  const world = crewsThatFill({ alpha: 1 });
  world.store.change((crews) => ({ ok: true, value: { ...crews, workers: [1, 2, 3, 4, 5, 6].map((slot): Worker => ({ id: `x${slot}`, project: "elsewhere", host: "claude", kind: "execute", spec: "other", target: String(slot), title: `other ${slot}`, madeAt: world.now(), sentAt: world.now(), state: "started", slot })) } }));
  await tick(world);
  expect(world.store.read().workers.filter(({ cloud, state }) => cloud && state === "started").map(({ target }) => target)).toEqual(["1"]);
});

test("a start that never came isn't sent again by itself, also when no place here is free", async () => {
  const world = crewsThatFill({ alpha: 1 }), job = await world.tick(ALPHA);
  while (job.state === "waiting" && !/^start .* in the cloud$/.test(job.call)) await world.jobs.advance(job.id);
  world.cloud.losesStarts = true;
  await world.jobs.advance(job.id, "answer lost");
  await world.jobs.finish(job.id);
  world.editRun(ALPHA, (run) => ({ ok: true, value: { ...run, workers: 1 } }));
  for (let rounds = 0; rounds < 4; rounds++) {
    await apply(world, { what: "wait", seconds: 16 * 60 });
    await tick(world);
  }
  const there = world.store.read().workers.filter(({ cloud }) => cloud);
  expect(there.map(({ target }) => target).filter((target) => target === "1")).toHaveLength(1);
  expect(there[0]).toMatchObject({ state: "withdrawn", leftWhy: expect.stringContaining("nothing came from the cloud") });
});

test("two ticks at once that chose different phases keep to the number", async () => {
  const world = crewsThatFill({ alpha: 1 }), first = await world.tick(ALPHA);
  while (first.state === "waiting" && first.call !== "look at the folders") await world.jobs.advance(first.id);
  world.plan.find(({ spec, id }) => spec === "alpha" && id === "1")!.asked = true;
  await tick(world);
  world.plan.find(({ spec, id }) => spec === "alpha" && id === "1")!.asked = false;
  await world.jobs.finish(first.id);
  expect(world.store.read().workers.filter(({ cloud }) => cloud).map(({ target, state }) => `${target} ${state}`)).toEqual(["2 started"]);
});

test("no machine there comes up: two die, nobody follows for an hour, then one is tried, and once one begins the number counts again", async () => {
  const world = withMorePhases(crewsThatFill({ alpha: 2 })), passes = async (minutes: number) => { await apply(world, { what: "wait", seconds: minutes * 60 }); await looks(); };
  // A tick reads the branches that the round before it saw.
  const looks = async () => { for (const _ of ["round", "tick"]) await tick(world); };
  const there = () => world.store.read().workers.filter(({ cloud }) => cloud).map(({ target, state }) => `${target} ${state}`);
  // Nobody works here, so nothing hides that the cloud stands still.
  world.editRun(ALPHA, (run) => ({ ok: true, value: { ...run, workers: 0 } }));
  world.cloud.machines.setupFails = true;
  await tick(world);
  const first = there();
  expect(first).toHaveLength(2);
  await passes(16);
  await passes(16);
  expect(there()).toEqual(first.map((each) => each.replace("started", "ended")));
  await passes(50);
  expect(there()).toHaveLength(2);
  await passes(11);
  expect(there()).toHaveLength(3);
  // It works again, and nobody tells the crew.
  world.cloud.machines.setupFails = false;
  for (const minutes of [16, 16, 61]) await passes(minutes);
  expect(there()).toHaveLength(4);
  const session = world.hosts.sessions.findLast(({ host }) => host === "claude-cloud")!;
  world.cloud.act(session, "claims");
  await tick(world);
  expect(there().filter((each) => each.endsWith("started"))).toHaveLength(2);
  expect(world.violations).toEqual([]);
});

test.each([ALPHA, BETA])("cloud starts tied on time wait one hour from the first stored worker's closure (%s closes first)", async (first) => {
  const world = withMorePhases(crewsThatFill());
  const fill = (crew: string) => withFilling.apply(world, { what: "whole tick", crew });
  await fill(ALPHA);
  await fill(BETA);
  for (const crew of [first, first === ALPHA ? BETA : ALPHA]) await withFilling.apply(world, { what: "setup breaks", crew });

  const rows = world.cloud.rows(), alpha = rows[0]!, beta = rows.find((row) => row.run === BETA)!;
  expect(alpha.madeAt).toBe(beta.madeAt);
  expect(alpha.leftAt! < beta.leftAt!).toBe(first === ALPHA);
  await withFilling.apply(world, { what: "setup works" });
  world.pass(alpha.leftAt! + 60 * 60_000 - world.now() - 1);
  await fill(ALPHA);
  expect(world.cloud.rows()).toHaveLength(rows.length);
  world.pass(1);
  await fill(ALPHA);
  expect(world.cloud.rows().slice(rows.length).map(({ run, state }) => [run, state])).toEqual([[ALPHA, "started"]]);
  expect(world.violations).toEqual([]);
  expect(world.cloud.trouble(world.now()).dead?.id).toBe(alpha.id);
});

test("a later start lifts the hold once a round saw its push, before the crew that sent it brings it home", async () => {
  const world = withMorePhases(crewsThatFill());
  const there = () => world.store.read().workers.filter(({ cloud, run, state }) => cloud && run === ALPHA && state === "started").map(({ target }) => target);
  const steps: FillingEvent[] = [
    { what: "launch in the cloud", crew: ALPHA, which: 0, nth: 5, luck: "answer lost", arrives: false },
    { what: "wait", seconds: 1900 },
    { what: "bad tick", crew: BETA, nth: 0, luck: "answer lost" },
    { what: "cloud", which: 0, does: "claims" },
    // This tick sees the push of beta's worker when it reads the board. Beta itself has not looked since.
    { what: "whole tick", crew: ALPHA },
  ];
  for (const step of steps) await withFilling.apply(world, step);
  expect(world.cloud.rows().find(({ run }) => run === BETA)?.cloud?.carried).toBeUndefined();
  expect(there()).toHaveLength(2);
  expect(world.violations).toEqual([]);
});

test.each([/^claim alpha execute 1$/, /^claim alpha execute 2$/])("a start that was past its last look goes on when another machine dies meanwhile (%s)", async (until) => {
  const world = withMorePhases(crewsThatFill()), job = await world.tick(ALPHA);
  while (job.state === "waiting" && !until.test(job.call)) await world.jobs.advance(job.id);
  await withFilling.apply(world, { what: "setup breaks", crew: ALPHA });
  expect(world.cloud.rows().some(({ state }) => state === "ended")).toBe(true);
  await world.jobs.finish(job.id);
  expect(world.violations).toEqual([]);
});

test("a folder that the look finds free is used in the same tick, also when a cloud worker finished before the look", async () => {
  await play<FillingEvent>(withMorePhases(crewsThatFill()), [
    { what: "setup breaks", crew: ALPHA },
    { what: "session", which: 2, does: "asks" },
    { what: "whole tick", crew: BETA },
    // A person goes on in the folder of phase 3 and closes it once everything is calm.
    { what: "by hand", which: 0 },
    { what: "launch in the cloud", crew: ALPHA, which: 0, nth: 0, luck: "dies", arrives: false },
    { what: "cloud", which: 0, does: "claims" },
  ], withFilling);
});

test("a cloud start reserved during another crew's pause can go through after the hour", async () => {
  const world = withMorePhases(crewsThatFill());
  await play<FillingEvent>(world, [
    { what: "tick", crew: ALPHA },
    { what: "setup breaks", crew: BETA },
    { what: "wait", seconds: 1900 },
    { what: "go on", which: 0, luck: "good" },
    { what: "go on", which: 0, luck: "good" },
    { what: "wait", seconds: 1900 },
    { what: "lane moves", which: 0 },
  ], withFilling);
  const rows = world.cloud.rows();
  const expiry = rows.find(row => row.run === BETA)!.leftAt! + 60 * 60_000;
  const first = rows.find(row => row.run === ALPHA)!;
  expect(first.madeAt).toBeLessThan(expiry);
  expect(first.sentAt!).toBeGreaterThanOrEqual(expiry);
});

// Shortest steps that random orders found, with their SIM_SEED.
test.each<[string, FillingEvent[]]>([
  ["a phase whose resumed worker is gone again starts with the first delivery that lands (224310324)", [
    { what: "setup breaks", crew: ALPHA },
    { what: "session", which: 2, does: "leaves edits" },
    { what: "wait", seconds: 1900 },
    { what: "launch in the cloud", crew: ALPHA, which: 0, nth: 0, luck: "refused", arrives: false },
    { what: "whole tick", crew: BETA },
    { what: "by hand", which: 0 },
    { what: "bad tick", crew: ALPHA, nth: 0, luck: "dies" },
  ]],
  ["a push of another crew's worker shows that machines come up, before that crew brings it home (706879120)", [
    { what: "launch in the cloud", crew: ALPHA, which: 0, nth: 5, luck: "answer lost", arrives: false },
    { what: "wait", seconds: 1900 },
    { what: "whole tick", crew: BETA },
    { what: "cloud", which: 0, does: "claims" },
    { what: "whole tick", crew: ALPHA },
    { what: "launch in the cloud", crew: ALPHA, which: 0, nth: 0, luck: "good", arrives: false },
  ]],
  ["the same for one that is told to stop (1005)", [
    { what: "setup breaks", crew: ALPHA },
    { what: "launch in the cloud", crew: ALPHA, which: 0, nth: 0, luck: "good", arrives: false },
    { what: "leave", which: 0, why: "stopped", nth: 0, luck: "good" },
    { what: "setup works" },
    { what: "cloud", which: 2, does: "claims" },
    { what: "whole tick", crew: BETA },
    { what: "cloud", which: 0, does: "claims" },
  ]],
])("%s", async (_, steps) => {
  await play(withMorePhases(crewsThatFill()), steps, withFilling);
});

test("whatever happens in whatever order, no crew sends more than its number, no phase goes there twice by itself, and everything gets done", async () => {
  const reached = new Set<string>();
  await holdsInEveryOrder(fillingEvents, (steps: readonly FillingEvent[]) => play(withMorePhases(crewsThatFill()), steps, withFilling, reached), 60);
  if (sameOrdersEveryTime) expect(FILLING_MOMENTS.filter((moment) => !reached.has(moment))).toEqual([]);
}, LONG_SEARCH_MS);

test("switching an uncapped refill to another provider at issue withdraws only the obsolete start", async () => {
  const world = crewsThatFill({ alpha: 1 });
  world.editRun(ALPHA, run => ({ ok: true, value: { ...run, workers: 0, cloudWorkers: undefined,
    cloudRefill: { host: "claude", home: "/first", limit: "uncapped" } } }));
  const job = await world.tick(ALPHA);
  while (job.state === "waiting" && !/^start .* in the cloud$/.test(job.call)) await world.jobs.advance(job.id);
  expect(job.state).toBe("waiting");
  world.editRun(ALPHA, run => ({ ok: true, value: { ...run, cloudRefill: { host: "codex", home: "/next", limit: 1 } } }));
  await world.jobs.finish(job.id);
  expect(world.hosts.sessions).toHaveLength(0);
  expect(world.cloud.rows()).toMatchObject([{ state: "withdrawn" }]);
});

test("without a number a crew does step by step what one does that was told zero, and never asks the cloud", async () => {
  await holdsInEveryOrder(events, async (steps: readonly Event[]) => {
    const [never, zero] = [computer(), computer()];
    zero.editRun(ALPHA, (run) => ({ ok: true, value: { ...run, cloudWorkers: 0 } }));
    for (const step of steps) {
      for (const world of [never, zero]) await apply(world, step);
      expect(zero.describe()).toBe(never.describe());
      expect(zero.jobs.waiting().map(({ call }) => call)).toEqual(never.jobs.waiting().map(({ call }) => call));
      expect(never.store.read().workers.filter(({ cloud }) => cloud)).toEqual([]);
      expect(unfilled(never, ALPHA)).toEqual([]);
    }
  }, 60);
}, LONG_SEARCH_MS);
