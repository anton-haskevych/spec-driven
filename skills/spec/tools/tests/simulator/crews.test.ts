import { expect, test } from "bun:test";
import { calmDown } from "./calm";
import { MOMENTS, momentsBetween, wrongNow } from "./checks";
import { computer } from "./computer";
import { apply, events, type Event } from "./events";
import { holdsInEveryOrder, sameOrdersEveryTime } from "./random-orders";

test("whatever happens in whatever order, no crew breaks a rule, and every crew recovers by itself", async () => {
  const reached = new Set<string>();
  await holdsInEveryOrder(events, async (steps: readonly Event[]) => {
    const world = computer();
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
  }, 450);
  if (sameOrdersEveryTime) expect([...reached].sort()).toEqual([...MOMENTS].sort());
});
