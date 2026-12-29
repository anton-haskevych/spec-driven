import { expect, test } from "bun:test";
import { computer, newRuns, type Computer } from "./computer";

const named = newRuns().map((run, i) => ({ ...run, workers: 0, cloudWorkers: 3 - i }));
const { spec: _spec, ...board } = { ...named[0]!, id: "board", cloudWorkers: 5 };

async function pass(world: Computer, run: string) {
  await world.jobs.finish((await world.tick(run)).id);
}

async function startFive(shared: boolean) {
  const runs = shared ? named : [board];
  const world = computer(undefined, { runs });
  const { plan, store } = world;
  plan.splice(0, plan.length, ...plan.filter(p => Number(p.id) <= 3));
  plan[5]!.needsMerged = ["alpha#1"];
  for (const run of runs) await pass(world, run.id);
  const { workers, claims } = store.read();
  expect(workers.map(w => w.title)).toEqual(["alpha execute 1", "alpha execute 2", "alpha execute 3", "beta execute 1", "beta execute 2"]);
  expect(workers.every(w => w.state === "started" && w.cloud && w.session && w.cwd)).toBeTrue();
  expect(new Set(workers.map(w => w.cwd)).size).toBe(5);
  expect(claims.map(c => c.spec + c.phase).sort()).toEqual(["alpha1", "alpha2", "alpha3", "beta1", "beta2"]);
  return { world, workers, runs };
}

for (const shared of [true, false]) {
  test((shared ? "two named crews" : "a board crew") + " admit three plus two independent phases", async () => {
    await startFive(shared);
  });
}

test("the board leaves a named crew its entire spec", async () => {
  const world = computer(undefined, { runs: [board, named[0]!] });
  await pass(world, board.id);
  expect(world.store.read().workers.map(w => w.spec)).toEqual(["beta", "beta", "beta", "beta"]);
});
