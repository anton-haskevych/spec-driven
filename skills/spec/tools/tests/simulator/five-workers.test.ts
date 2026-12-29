import { expect, test } from "bun:test";
import { apply } from "./events";
import { pullNews } from "../../pr/pull-event-rules";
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

test("the board leaves a named crew its entire spec", async () => {
  const world = computer(undefined, { runs: [board, named[0]!] });
  await pass(world, board.id);
  expect(world.store.read().workers.map(w => w.spec)).toEqual(["beta", "beta", "beta", "beta"]);
});

async function finishFive(shared: boolean) {
  const started = await startFive(shared);
  const { world: { cloud, hosts }, workers } = started;
  const peers = new Map<string, string>();
  for (const run of started.world.store.read().runs) if (run.spec) cloud.shared.add(run.spec);
  const results = workers.map(worker => {
    const session = hosts.sessions.find(s => s.id === worker.session)!;
    cloud.act(session, "one task");
    const first = cloud.branches.get(worker.cloud!.branch)!;
    const peer = peers.get(worker.spec);
    cloud.push(worker, { merges: shared && peer ? [peer] : [], body: "checks passed", notes: ["Spec-Task: " + worker.target + ".2", "Spec-State: done"] });
    const tip = cloud.branches.get(worker.cloud!.branch)!;
    if (worker.title !== "alpha execute 1") peers.set(worker.spec, tip);
    return { worker, first, tip, taskTip: tip, destination: shared ? "feat/" + worker.spec : worker.branch! };
  });
  return { ...started, results };
}

type Five = Awaited<ReturnType<typeof finishFive>>;

function integrated({ world: { cloud, violations }, results }: Five, from = 0) {
  const expected = results.slice(from);
  const actual = cloud.writes.map(w => [w.worker, w.tip, w.destination]);
  expect(actual.sort()).toEqual(expected.map(({ worker, tip, destination }) => [worker.id, tip, destination]).sort());
  for (const { worker, destination, tip, first, taskTip } of expected) {
    const head = cloud.branches.get(destination)!;
    expect(cloud.has(head, first) && cloud.has(head, tip)).toBeTrue();
    const saved = cloud.ticks().filter(t => t.by === worker.session);
    expect(saved.map(t => [t.spec, t.task, t.sha, t.at])).toEqual([
      [worker.spec, worker.target + ".1", first, "origin"], [worker.spec, worker.target + ".2", taskTip, "origin"],
    ]);
  }
  expect(violations).toEqual([]);
}

async function reconcile({ world, results, runs }: Five) {
  const result = results[0]!, { worker, destination } = result;
  const { cloud, store } = world;
  expect(store.read().workers.find(w => w.id === worker.id)?.cloud?.returned?.[0]).toMatchObject({ about: "moved", tip: result.tip });
  cloud.push(worker, { body: "checks passed", merges: [cloud.branches.get(destination)!], notes: ["Spec-Ack: 1", "Spec-State: done"] });
  result.tip = cloud.branches.get(worker.cloud!.branch)!;
  await pass(world, runs[0]!.id);
}

async function stallFirst({ world, runs }: Five) {
  const { jobs } = world;
  const job = await world.tick(runs[0]!.id), held = "deliver alpha execute 1";
  while (job.state === "waiting" && job.call !== held) await jobs.advance(job.id);
  expect(job.call).toBe(held);
  await jobs.except(job.id, held);
  return job;
}

for (const shared of [true, false]) {
  test((shared ? "two crews" : "one crew") + " finish four deliveries during a stall and start B3 only with A1 on main", async () => {
    const five = await finishFive(shared);
    const { world, runs, results } = five, { cloud, jobs, store } = world;
    const before = cloud.observations.length;
    const job = await stallFirst(five);
    if (shared) await pass(world, runs[1]!.id);
    const observed = cloud.observations.slice(before);
    expect(observed.map(ids => ids.length)).toEqual(shared ? [3, 2] : [5]);
    expect(observed.flat().sort()).toEqual(results.map(({ worker }) => worker.id).sort());
    integrated(five, 1);
    expect(store.read().claims.map(c => c.spec + c.phase)).toEqual(["alpha1"]);
    expect(store.read().workers.some(w => w.title === "beta execute 3")).toBeFalse();
    await jobs.finish(job.id);
    if (shared) await reconcile(five);
    integrated(five);
    const consumer = runs.at(-1)!.id;
    await pass(world, consumer);
    expect(store.read().workers.some(w => w.title === "beta execute 3")).toBeFalse();
    const required = results[0]!;
    expect(cloud.has(cloud.branches.get("feat/beta-C")!, required.tip)).toBeFalse();
    cloud.merge(required.worker, required.destination);
    await pass(world, consumer);
    const starts = store.read().workers.filter(w => w.title === "beta execute 3");
    expect(starts.map(w => w.state)).toEqual(["started"]);
    expect(cloud.has(starts[0]!.cloud!.base!, required.tip)).toBeTrue();
    integrated(five);
  });
}

test.each(["missing", "unreadable", "unchanged"])("one %s worker observation leaves only its own work outstanding", async fault => {
  const five = await finishFive(false);
  const { world, results } = five, { cloud, store } = world;
  const { worker, tip } = results[0]!, branch = worker.cloud!.branch;
  if (fault === "missing") cloud.branches.delete(branch);
  if (fault === "unreadable") cloud.unreadable.add(branch);
  if (fault === "unchanged") cloud.branches.set(branch, worker.cloud!.base!);
  await pass(world, board.id);
  integrated(five, 1);
  expect(cloud.ticks().filter(t => t.by === worker.session)).toBeEmpty();
  expect(store.read().claims.map(c => c.spec + c.phase)).toEqual(["alpha1"]);
  cloud.branches.set(branch, tip);
  cloud.unreadable.clear();
  await pass(world, board.id);
  integrated(five);
});

test("a held PR changes after approval before takeover without blocking unrelated deliveries", async () => {
  const five = await finishFive(false);
  const { world, results } = five, { cloud } = world;
  const { worker, destination: branch } = results[0]!;
  const approved = { number: 9, branch, state: "OPEN", draft: false, held: true, reviewIds: ["r1"],
    review: "approved", headRefOid: cloud.branches.get(branch)! } as const;
  cloud.laneMoves(worker);
  const changed = { ...approved, headRefOid: cloud.branches.get(branch)! };
  cloud.pulls.set(branch, changed);
  await apply(world, { what: "take over", crew: board.id });
  await pass(world, board.id);
  integrated(five, 1);
  expect(cloud.branches.get(branch)).toBe(changed.headRefOid);
  expect(cloud.pulls.get(branch)?.held).toBeTrue();
  expect(cloud.lineOf(worker).commits).toHaveLength(2);
  expect(world.store.read().workers.filter(w => w.title === "beta execute 3")).toBeEmpty();
  expect(pullNews(approved, changed)).toContain("changed after approval");
});

test("a lost reply before takeover leaves only cleanup to repeat across five completions", async () => {
  const five = await finishFive(false), { world } = five;
  const { jobs, store } = world, job = await stallFirst(five);
  integrated(five, 1);
  await jobs.advance(job.id, "answer lost");
  await jobs.finish(job.id);
  integrated(five);
  expect(store.read().claims.map(c => c.spec + c.phase)).toEqual(["alpha1"]);
  await apply(world, { what: "take over", crew: board.id });
  await pass(world, board.id);
  integrated(five);
  expect(world.reached.has("a lost delivery reply was verified")).toBeTrue();
  expect(store.read().claims).toBeEmpty();
});
