import { expect, test } from "bun:test";
import { hubFolder } from "../hub-fixture";
import { MOMENTS } from "./checks";
import { computer } from "./computer";
import { crewsInHub } from "./crews-in-hub";
import { apply, events, type Event } from "./events";
import { play } from "./play";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";

test("whatever happens in whatever order, no crew breaks a rule, and every crew recovers by itself", async () => {
  const reached = new Set<string>();
  await holdsInEveryOrder(events, (steps: readonly Event[]) => play(computer(), steps, { apply }, reached), 450);
  if (sameOrdersEveryTime) expect([...reached].sort()).toEqual([...MOMENTS].sort());
}, LONG_SEARCH_MS);

// Every save waits for the disk, so these are fewer, and nobody looks for the shortest steps.
test("the hub's tables hold the same", async () => {
  await holdsInEveryOrder(events, async (steps: readonly Event[]) => {
    using home = hubFolder();
    await play(computer(crewsInHub(home.open())), steps, { apply });
  }, 12, { shortest: false });
}, LONG_SEARCH_MS);

test("crews finish code, setup and checks through interruptions while design and asks remain", async () => {
  await holdsInEveryOrder(events, async (steps: readonly Event[]) => {
    const world = computer();
    for (const phase of world.plan) phase.work = "code";
    for (const spec of ["alpha", "beta"]) {
      const first = world.plan.find(p => p.spec === spec)!;
      for (const work of ["design", "setup", "check", "ask"] as const) {
        world.plan.push({ ...first, id: work, group: work, work });
      }
    }
    await play(world, steps, { apply });
  }, 12);
}, LONG_SEARCH_MS);
