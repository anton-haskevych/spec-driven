import { expect, test } from "bun:test";
import { act, apply, events, type Event } from "./events";
import { crewsThatFill, FILLING_MOMENTS, fillingEvents, unfilled, withFilling, type FillingEvent } from "./filling";
import { computer } from "./computer";
import { play } from "./play";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";
import { ALPHA } from "./story";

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

test("whatever happens in whatever order, no crew sends more than its number, no phase goes there twice by itself, and everything gets done", async () => {
  const reached = new Set<string>();
  await holdsInEveryOrder(fillingEvents, (steps: readonly FillingEvent[]) => play(crewsThatFill(), steps, withFilling, reached), 90);
  if (sameOrdersEveryTime) expect(FILLING_MOMENTS.filter((moment) => !reached.has(moment))).toEqual([]);
}, LONG_SEARCH_MS);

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
