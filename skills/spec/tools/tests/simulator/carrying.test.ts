import { expect, test } from "bun:test";
import { workerInTheCloud } from "./cloud";
import { tasksOf } from "./cloud-world";
import { CLOUD_MOMENTS, cloudEvents, withCloud, type CloudEvent } from "./cloud-events";
import { wrongNow } from "./checks";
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

// #176, seed 503005978, case 251. The takeover saw no claim before the cloud launch.
test("a delayed takeover leaves the replacement cloud worker its claim and handover", async () => {
  const world = computer();
  const steps: CloudEvent[] = [
    { what: "bad tick", crew: ALPHA, nth: 0, luck: "answer lost" },
    { what: "take away", crew: ALPHA },
    { what: "go on", which: 0, luck: "good" },
    { what: "session", which: 0, does: "gives back" },
    { what: "wait", seconds: 1900 },
    { what: "launch in the cloud", crew: ALPHA, which: 0, nth: 0, luck: "good", arrives: false },
    { what: "lane moves", which: 0 },
    { what: "session", which: 0, does: "asks" },
    { what: "goes wrong", which: 1, wrong: "conflict" },
  ];
  for (const step of steps) await withCloud.apply(world, step);
  const [taking] = world.jobs.waiting();
  expect(taking?.call).toBe("take alpha execute 1 away");
  const worker = world.store.read().workers.find(row => row.cloud)!;
  expect(worker).toMatchObject({ spec: "alpha", target: "1", state: "started" });
  const claim = world.origin.refs.get("alpha/1")!;
  expect(claim.claim.sessionId).toBe(worker.session!);
  const held = { spec: "alpha", phase: "1", session: worker.session, sha: claim.sha };
  expect(world.store.read().claims).toContainEqual(expect.objectContaining(held));

  await world.jobs.finish(taking!.id);
  expect(world.origin.refs.get("alpha/1")).toEqual(claim);
  expect(world.store.read().claims).toContainEqual(expect.objectContaining(held));
  expect(world.store.read().workers).toContainEqual(worker);
  expect(world.hosts.sessions.find(session => session.id === worker.session)?.title).toBe(worker.title);
  await play(world, [], withCloud);
});

async function takeoverBeforePlacement() {
  const world = computer();
  await withCloud.apply(world, { what: "whole tick", crew: ALPHA });
  await withCloud.apply(world, { what: "take away", crew: ALPHA });
  const taking = world.jobs.waiting()[0]!;
  await world.jobs.advance(taking.id);
  await world.jobs.advance(taking.id);
  expect(taking.call).toBe("change the rows");
  const person = world.hosts.sessions.find(session => session.id === taking.by)!;
  const claim = world.origin.refs.get("alpha/1")!;
  expect(claim.claim.sessionId).toBe(person.id);
  async function originalStops() {
    await withCloud.apply(world, { what: "session", which: 0, does: "dies" });
    await withCloud.apply(world, { what: "wait", seconds: 1900 });
  }
  return { world, person, claim, originalStops, taking };
}

test("the original worker cannot reclaim the phase while its replacement is being placed", async () => {
  const { world, taking, claim } = await takeoverBeforePlacement();
  const original = world.hosts.sessions[0]!;
  const before = world.store.read().workers;
  expect(world.takeClaim(original)).toBeFalse();
  expect(world.store.read().workers).toEqual(before);
  expect(wrongNow(world)).toEqual([]);

  await world.jobs.finish(taking.id);
  expect(world.store.read().workers.filter(row => row.target === "1")).toMatchObject([
    { state: "ended", closing: { takenOver: true } },
    { session: taking.by, state: "started", claimedAt: world.now() },
  ]);
  expect(world.origin.refs.get("alpha/1")).toEqual(claim);
  expect(wrongNow(world)).toEqual([]);
});

test("a later claim by the same session can only be placed by a fresh command", async () => {
  const { world, person, taking, claim } = await takeoverBeforePlacement();
  world.giveClaimBack(person);
  expect(world.claimFor(person, world.plan[0]!)).toBeTrue();
  const current = world.origin.refs.get("alpha/1")!;
  expect(current.sha).not.toBe(claim.sha);
  const before = world.store.read();
  await world.jobs.finish(taking.id);
  expect(world.store.read()).toEqual(before);
  expect(world.takeClaim(person)).toBeTrue();
  expect(world.origin.refs.get("alpha/1")).toEqual(current);
  expect(wrongNow(world)).toEqual([]);
});

test("only a fresh claim can take over the running worker after its row changes", async () => {
  const { world, person, claim, taking } = await takeoverBeforePlacement();
  await withCloud.apply(world, { what: "move", which: 0 });
  const changed = world.store.read().workers.find(row => row.moveToCloud)!;
  expect(changed).toMatchObject({ target: "1", state: "started" });
  await world.jobs.finish(taking.id);
  expect(world.store.read().workers).toContainEqual(changed);
  expect(world.origin.refs.get("alpha/1")).toEqual(claim);

  expect(world.takeClaim(person)).toBeTrue();
  const rows = world.store.read().workers;
  expect(rows.find(row => row.id === changed.id)).toMatchObject({ state: "ended", moveToCloud: changed.moveToCloud, closing: { takenOver: true } });
  expect(rows.filter(row => row.target === "1" && row.state === "started")).toMatchObject([{ session: person.id }]);
  expect(world.origin.refs.get("alpha/1")).toEqual(claim);
});

test("a fresh claim recovers after the takeover process and original worker die", async () => {
  const { world, person, claim, originalStops, taking } = await takeoverBeforePlacement();
  world.jobs.kill(taking.id);
  await originalStops();
  await withCloud.apply(world, { what: "whole tick", crew: ALPHA });
  expect(world.takeClaim(person)).toBeTrue();
  expect(world.store.read().workers.filter(row => row.target === "1" && row.state === "started")).toMatchObject([{ session: person.id }]);
  expect(world.origin.refs.get("alpha/1")).toEqual(claim);
});

test("a takeover retry cannot displace a replacement that has yet to claim", async () => {
  const { world, person, originalStops, taking } = await takeoverBeforePlacement();
  world.jobs.kill(taking.id);
  world.giveClaimBack(person);
  await originalStops();
  await world.jobs.finish((await world.launchNamed(ALPHA, "1", false)).id);
  const replacement = world.store.read().workers.find(row => row.target === "1" && row.state === "started")!;
  expect(world.named.has(replacement.id)).toBeTrue();
  expect(world.takeClaim(person)).toBeFalse();
  expect(world.store.read().workers).toContainEqual(replacement);
  expect(world.origin.refs.has("alpha/1")).toBeFalse();
});

// #187, seed 304261910. A manual resume reuses the original row, before its replacement.
test.each(["finishes", "asks"] as const)("a resumed worker moves after its replacement %s", async does => {
  const world = computer();
  const tick = { what: "whole tick", crew: ALPHA } as const;
  const steps: CloudEvent[] = [
    tick, { what: "session", which: 1, does: "gives back" }, tick,
    { what: "session", which: 3, does }, tick, { what: "by hand", which: 0 }, tick,
    { what: "move", which: 1 }, { what: "session", which: 1, does: "dies" },
    { what: "wait", seconds: 1900 }, { what: "answer", crew: ALPHA }, tick,
  ];
  for (const step of steps) await withCloud.apply(world, step);
  const rows = world.store.read().workers.filter(row => row.spec === "alpha" && row.target === "2");
  expect(rows[0]).toMatchObject({ state: "ended", moveToCloud: { notes: [] } });
  expect(rows[1]).toMatchObject({ state: "ended" });
  if (does === "finishes") expect(rows).toHaveLength(2);
  else expect(rows.slice(2)).toMatchObject([{ state: "started", cloud: { base: "c0ffee" } }]);
  expect(withCloud.wrong?.(world)).toEqual([]);
});

const withTwo = () => {
  const world = computer();
  workerInTheCloud(world, ALPHA, "1");
  workerInTheCloud(world, BETA, "2");
  return world;
};

test("a lane moves during a competing cloud launch", async () => {
  await play<CloudEvent>(withTwo(), [
    { what: "launch in the cloud", crew: ALPHA, which: 0, nth: 0, luck: "good", arrives: false },
    { what: "lane moves", which: 0 },
  ], withCloud);
});

// #193, seed 977512525. All tasks are ticked before the answer can reach the worker.
test("the final PR waits for a paused cloud worker to hand back its phase after resume", async () => {
  await play<CloudEvent>(computer(), [
    { what: "launch in the cloud", crew: ALPHA, which: 2, nth: 0, luck: "good", arrives: false },
    { what: "cloud", which: 0, does: "all but done" },
    { what: "pause", crew: ALPHA },
    { what: "cloud", which: 0, does: "asks" },
    { what: "cloud", which: 0, does: "dies" },
  ], withCloud);
});

// #203, seed 189047540, case 285. What it is told goes out one at a time, so it takes ten hours until it is closed.
test("a cloud worker that asked twice and died is closed after everything it was to hear", async () => {
  await play<CloudEvent>(withTwo(), [
    { what: "lane moves", which: 0 },
    { what: "cloud", which: 0, does: "asks" },
    { what: "whole tick", crew: ALPHA },
    { what: "cloud", which: 0, does: "asks" },
    { what: "cloud", which: 0, does: "dies" },
  ], withCloud);
});

// #210, seed 809662193, case 266. A person was asked about its "done" while the answer to its question was on its way.
test("an answer on its way is still known after a second done that came too early", async () => {
  await play<CloudEvent>(withTwo(), [
    { what: "cloud", which: 1, does: "done too early" },
    { what: "whole tick", crew: BETA },
    { what: "cloud", which: 3, does: "asks" },
    { what: "goes wrong", which: 1, wrong: "key" },
    { what: "bad tick", crew: ALPHA, nth: 0, luck: "answer lost" },
    { what: "bad tick", crew: BETA, nth: 1, luck: "answer lost" },
    { what: "cloud", which: 1, does: "done too early" },
    { what: "go on", which: 0, luck: "good" },
  ], withCloud);
});

test("whatever happens in whatever order, what cloud workers pushed gets home once and nobody is stuck", async () => {
  const reached = new Set<string>();
  // Half of them begin with two at work, and the others with nobody in the cloud.
  let runs = 0;
  await holdsInEveryOrder(cloudEvents, (steps: readonly CloudEvent[]) => play(runs++ % 2 ? withTwo() : computer(), steps, withCloud, reached), 300);
  if (sameOrdersEveryTime) expect(CLOUD_MOMENTS.filter((moment) => !reached.has(moment))).toEqual([]);
}, LONG_SEARCH_MS);
