import { calmDown } from "./calm";
import { momentsBetween, wrongNow } from "./checks";
import type { Computer } from "./computer";

// Everything that a random order does, checked after every step and once it is calm again.
export interface Playing<Step> {
  apply(world: Computer, step: Step): Promise<void>;
  wrong?(world: Computer): string[];
  // Before the calm, and after it.
  settle?(world: Computer): void;
  atTheEnd?(world: Computer): string[];
}

export async function play<Step>(world: Computer, steps: readonly Step[], { apply, wrong = () => [], settle = () => {}, atTheEnd = () => [] }: Playing<Step>, reached = new Set<string>()): Promise<void> {
  const told: string[] = [];
  const check = (found: string[]) => {
    if (found.length) throw Error([...told, "", ...found, "", world.describe()].join("\n"));
  };
  for (const step of steps) {
    const before = world.store.read();
    await apply(world, step);
    told.push(JSON.stringify(step));
    check([...wrongNow(world), ...wrong(world)]);
    for (const moment of momentsBetween(before, world.store.read(), world.jobs)) reached.add(moment);
  }
  told.push("then everything calms down");
  settle(world);
  check([...await calmDown(world), ...wrong(world), ...atTheEnd(world)]);
  for (const moment of world.reached) reached.add(moment);
}
