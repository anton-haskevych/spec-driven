import { expect } from "bun:test";
import { wrongNow } from "./checks";
import { computer } from "./computer";
import { apply, type Event } from "./events";
import type { Luck } from "./processes";

export const ALPHA = "crew-alpha", BETA = "crew-beta";

// The same made-up computer as in the random orders, told one event at a time.
export function story() {
  const world = computer();
  const { store, jobs, hosts } = world;
  const happens = async (...events: Event[]) => {
    for (const event of events) await apply(world, event);
    expect(wrongNow(world)).toEqual([]);
  };
  return {
    ...world, happens,
    tick: (crew: typeof ALPHA | typeof BETA) => happens({ what: "whole tick", crew }),
    wait: (seconds: number) => happens({ what: "wait", seconds }),
    // Lets the only waiting process go on until it is about to make this call.
    async until(call: RegExp) {
      const job = jobs.waiting().at(-1)!;
      while (job.state === "waiting" && !call.test(job.call)) await jobs.advance(job.id);
      return { goesOn: (luck: Luck) => jobs.advance(job.id, luck), finish: () => jobs.finish(job.id), dies: () => jobs.kill(job.id) };
    },
    rows: (target: string, spec = "alpha") => store.read().workers.filter((worker) => worker.spec === spec && worker.target === target).map(({ state }) => state),
    running: (spec = "alpha") => hosts.sessions.filter((each) => hosts.alive(each) && each.title.startsWith(spec)).map(({ title }) => title).sort(),
    run: (id = ALPHA) => store.read().runs.find((each) => each.id === id)!,
  };
}
