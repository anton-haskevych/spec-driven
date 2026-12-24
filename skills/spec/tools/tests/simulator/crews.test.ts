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
