import { expect, test } from "bun:test";
import { workerInTheCloud } from "./cloud";
import { tasksOf } from "./cloud-world";
import { CLOUD_MOMENTS, cloudEvents, withCloud, type CloudEvent } from "./cloud-events";
import { computer } from "./computer";
import { play } from "./play";
import { holdsInEveryOrder, LONG_SEARCH_MS, sameOrdersEveryTime } from "./random-orders";
import { ALPHA, BETA, story } from "./story";

// What a cloud worker pushed comes home with the ticks of its crew.

test("a worker pushed its tasks and its done: one tick closes them, delivers once, gives the claim back and starts nobody there", async () => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1"), phase = it.plan[0]!;
  it.cloud.act(worker.itself, "finishes");
  await it.tick(ALPHA);
  expect(tasksOf(phase).map((task) => it.cloud.ticks().find((tick) => tick.task === task)?.at)).toEqual(["origin", "origin"]);
  expect(it.cloud.delivered.size).toBe(1);
  expect(worker.row()).toMatchObject({ state: "ended", leftWhy: "finished its phase" });
  expect(worker.isClaimed()).toBeFalse();
  expect(it.rows("1")).toEqual(["ended"]);
  await it.tick(ALPHA);
  expect(it.rows("1")).toEqual(["ended"]);
  expect(it.cloud.branches.has(worker.row()!.cloud!.branch)).toBeFalse();
});

test("a process dies before its message is sent: the worker hears once what came back, and a person is asked the second time", async () => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1"), wrong = () => { it.cloud.act(worker.itself, "finishes"); it.cloud.goesWrong(worker.row()!, "conflict"); };
  wrong();
  await it.happens({ what: "tick", crew: ALPHA });
  await (await it.until(/^send in/)).goesOn("dies");
  expect([worker.itself.told, worker.row()!.cloud!.returned]).toEqual([[], [expect.objectContaining({ about: "conflict" })]]);
  // Only a commit could confirm it, so it counts as lost after 45 minutes.
  await it.wait(46 * 60);
  await it.tick(ALPHA);
  await it.tick(ALPHA);
  await it.tick(ALPHA);
  expect(worker.itself.told).toEqual([expect.stringMatching(/^Message 2\n\n(.|\n)*conflict at/)]);
  expect(it.cloud.questions.all().length).toBe(0);
  wrong();
  await it.tick(ALPHA);
  await it.tick(ALPHA);
  expect([worker.itself.told.length, it.cloud.questions.all().length, it.rows("1"), worker.isClaimed()]).toEqual([1, 1, ["started"], true]);
});

test("a worker that is to end hands over: its tasks are ticked, its words and its last commits reach the next one, and nobody writes to it", async () => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1");
  it.cloud.act(worker.itself, "one task");
  await it.tick(ALPHA);
  it.cloud.act(worker.itself, "claims");
  it.cloud.laneMoves(worker.row()!);
  it.store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((row) => row.id === worker.id ? { ...row, cloud: { ...row.cloud!, leaves: { by: it.now(), why: "back" } } } : row) } }));
  await it.tick(ALPHA);
  expect(worker.row()).toMatchObject({ state: "ended", leftWhy: "was brought back to this computer" });
  expect(it.cloud.ticks()).toMatchObject([{ task: "1.1", at: "origin" }]);
  expect(it.cloud.notes.get("alpha 1")).toMatch(/^half of it\n\n.*origin\/cloud\/alpha-1-1a2b3c4d, up to c0000/);
  expect(worker.itself.told).toEqual([]);
  expect(it.rows("1")).toEqual(["ended", "started"]);
  await it.tick(ALPHA);
  expect(it.cloud.branches.has("cloud/alpha-1-1a2b3c4d")).toBeTrue();
});

test("given up while a tick of it waits here: its phase stays taken until the board has the tick", async () => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1");
  it.cloud.act(worker.itself, "one task");
  await it.tick(ALPHA);
  it.store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((row) => row.id === worker.id ? { ...row, state: "ended", leftAt: it.now(), closing: { givenUp: true } } : row) } }));
  await it.tick(ALPHA);
  expect([worker.isClaimed(), it.rows("1")]).toEqual([true, ["ended"]]);
  for (const tick of it.cloud.ticks()) tick.at = "origin";
  await it.tick(ALPHA);
  expect([worker.isClaimed(), it.rows("1")]).toEqual([false, ["ended", "started"]]);
});

const withTwo = () => {
  const world = computer();
  workerInTheCloud(world, ALPHA, "1");
  workerInTheCloud(world, BETA, "2");
  return world;
};

test("whatever happens in whatever order, what cloud workers pushed gets home once and nobody is stuck", async () => {
  const reached = new Set<string>();
  // Half of them begin with two at work, and the others with nobody in the cloud.
  let runs = 0;
  await holdsInEveryOrder(cloudEvents, (steps: readonly CloudEvent[]) => play(runs++ % 2 ? withTwo() : computer(), steps, withCloud, reached), 300);
  if (sameOrdersEveryTime) expect(CLOUD_MOMENTS.filter((moment) => !reached.has(moment))).toEqual([]);
}, LONG_SEARCH_MS);
