import { expect, test } from "bun:test";
import { hubFolder } from "../hub-fixture";
import { calmDown } from "./calm";
import { MOMENTS, momentsBetween, wrongNow } from "./checks";
import { computer, type Computer } from "./computer";
import { crewsInHub } from "./crews-in-hub";
import { apply, events, type Event } from "./events";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";

async function play(world: Computer, steps: readonly Event[], reached = new Set<string>()): Promise<void> {
  const told: string[] = [];
  const check = (wrong: string[]) => {
    if (wrong.length) throw Error([...told, "", ...wrong, "", world.describe()].join("\n"));
  };
  for (const step of steps) {
    const before = world.store.read();
    await apply(world, step);
    told.push(JSON.stringify(step));
    check(wrongNow(world));
    for (const moment of momentsBetween(before, world.store.read(), world.jobs)) reached.add(moment);
  }
  told.push("then everything calms down");
  check(await calmDown(world));
  for (const moment of world.reached) reached.add(moment);
}

test("whatever happens in whatever order, no crew breaks a rule, and every crew recovers by itself", async () => {
  const reached = new Set<string>();
  await holdsInEveryOrder(events, (steps: readonly Event[]) => play(computer(), steps, reached), 450);
  if (sameOrdersEveryTime) expect([...reached].sort()).toEqual([...MOMENTS].sort());
}, LONG_SEARCH_MS);

// Every save waits for the disk, so these are fewer, and nobody looks for the shortest steps.
test("the hub's tables hold the same", async () => {
  await holdsInEveryOrder(events, async (steps: readonly Event[]) => {
    using home = hubFolder();
    await play(computer(crewsInHub(home.open())), steps);
  }, 12, { shortest: false });
}, LONG_SEARCH_MS);
