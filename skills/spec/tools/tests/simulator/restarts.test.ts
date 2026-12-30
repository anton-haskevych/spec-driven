import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";
import type { Calm } from "./calm";
import { computer, type Computer } from "./computer";
import { apply, kinds, type Event } from "./events";
import { RESTART_RULES, type Does, type RestartRules } from "./outside-changes";
import { titleOf } from "./plan";
import { play } from "./play";
import { holdsInEveryOrder, LONG_SEARCH_MS } from "./random-orders";
import { ALPHA } from "./story";

// A setup phase whose worker dies in the middle of a change that can't be taken back.
function setupStory(broken: Partial<RestartRules> = {}) {
  const world = computer(undefined, undefined, { ...RESTART_RULES, ...broken });
  for (const phase of world.plan) phase.done = true;
  const setup = world.outside.add(world.plan, "alpha");
  const alive = () => world.hosts.sessions.findIndex((session) => world.hosts.alive(session));
  const session = (does: Does | "dies") => apply(world, { what: "session", which: alive(), does });
  const starts = () => world.hosts.sessions.filter(({ title }) => title === titleOf(setup)).length;
  const tick = async () => {
    world.pass(130_000);
    await apply(world, { what: "whole tick", crew: ALPHA });
  };
  return {
    ...world, setup, session, starts, tick,
    answered: () => apply(world, { what: "answer", crew: ALPHA }),
    // One worker that comes this far and dies.
    async breaksOff(does?: Does) {
      await tick();
      if (does) await session(does);
      await session("dies");
    },
  };
}

describe("a setup worker that broke off", () => {
  test.each(["notes a change", "makes a change"] as const)("right after it %s: the note reaches the next one, which looks and makes it once", async (does) => {
    const it = setupStory();
    await it.breaksOff(does);
    await it.tick();
    await it.session("finishes");
    // Only the first change has a note. Whether the second was made nobody can tell.
    expect([it.setup.asked, it.setup.done]).toEqual([true, false]);
    await it.answered();
    await it.tick();
    await it.session("finishes");
    expect(it.setup.done).toBe(true);
    expect(it.outside.happened).toEqual(["change a of alpha execute setup", "change b of alpha execute setup"]);
    expect(it.violations).toEqual([]);
  });

  test("without a note the next one asks instead of making the change again, and the answer finds the phase going on", async () => {
    const it = setupStory();
    await it.breaksOff("makes a change unnoted");
    await it.tick();
    await it.session("finishes");
    expect([it.setup.asked, it.outside.happened.length]).toEqual([true, 1]);
    await it.answered();
    await it.tick();
    expect(it.starts()).toBe(3);
    expect(it.violations).toEqual([]);
  });

  test("after two tries without a finished task nobody starts it by itself, and a finished task gives it two more", async () => {
    const it = setupStory();
    for (const _ of [1, 2]) await it.breaksOff("notes a change");
    await it.tick();
    expect(it.starts()).toBe(2);
    const named = await it.launchNamed(ALPHA, "setup", false);
    await it.jobs.finish(named.id);
    await it.session("finishes");
    expect(it.setup.asked).toBe(true);
    await it.answered();
    for (const _ of [1, 2]) await it.breaksOff();
    await it.tick();
    expect(it.starts()).toBe(5);
    expect(it.violations).toEqual([]);
  });
});

test.each<[string, Partial<RestartRules>, Does, string]>([
  ["the note is lost on its way", { delivered: () => "" }, "makes a change", "the note of alpha execute setup didn't reach"],
  ["nobody says that somebody was there before", { begunBefore: () => false }, "makes a change unnoted", "change a of alpha execute setup was made twice"],
  ["the crew never stops", { stopped: () => false }, "notes a change", "alpha execute setup was started again after 2 tries without a finished task"],
])("it is noticed when %s", async (_, broken, does, noticed) => {
  const it = setupStory(broken);
  for (const _ of [1, 2]) await it.breaksOff(does);
  await it.tick();
  await it.session("finishes");
  expect(it.violations.join("\n")).toContain(noticed);
});

const steps = fc.array(fc.oneof(...kinds, { weight: 25, arbitrary: fc.record({ what: fc.constant("session" as const), which: fc.nat(11), does: fc.constantFrom("notes a change", "makes a change", "makes a change unnoted") }) }), { minLength: 20, maxLength: 70, size: "max" });

// The overseer answers what is asked, and says what to change about a phase that was stopped.
const overseerCares = (world: Computer): Calm => ({ rounds: 6, async eachRound() {
  for (const phase of world.plan.filter((each) => world.outside.has(each) && !each.done)) {
    phase.asked = false;
    if (!world.outside.mayRest(phase)) continue;
    const launch = await world.launchNamed(`crew-${phase.spec}`, phase.id, false);
    await world.jobs.finish(launch.id);
  }
} });

test("whatever interrupts setup, no change is made twice, the crew stops in time, and it is done in the end", async () => {
  let made = 0;
  await holdsInEveryOrder(steps, async (given: readonly Event[]) => {
    const world = computer();
    for (const phase of world.plan) phase.done = !["1", "2"].includes(phase.id);
    for (const spec of ["alpha", "beta"]) world.outside.add(world.plan, spec);
    await play(world, given, { apply, calm: overseerCares });
    made += world.outside.happened.length;
  }, 60);
  expect(made).toBeGreaterThan(200);
}, LONG_SEARCH_MS);
