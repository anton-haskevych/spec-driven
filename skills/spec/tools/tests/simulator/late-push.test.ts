import { expect, test } from "bun:test";
import { workerInTheCloud } from "./cloud";
import { ALPHA, story } from "./story";

test("a new commit during delivery survives a lost deletion lease and unreadable reply across takeover", async () => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1");
  const { cloud } = it, row = worker.row()!, branch = row.cloud!.branch;
  cloud.act(worker.itself, "finishes");
  const first = cloud.branches.get(branch)!;
  await it.happens({ what: "tick", crew: ALPHA });
  const blocked = await it.until(/^deliver /);
  cloud.push(row, { body: "verify passed again", notes: ["Spec-State: done"] });
  const second = cloud.branches.get(branch)!;
  expect(first).not.toBe(second);
  await blocked.goesOn("good");
  await (await it.until(/^remove /)).goesOn("answer lost");
  await blocked.finish();
  expect([worker.row()?.state, worker.isClaimed(), cloud.branches.get(branch)]).toEqual(["started", true, second]);
  expect(worker.row()?.cloud?.swept).toBeUndefined();
  await it.happens({ what: "take over", crew: ALPHA });
  await it.tick(ALPHA);
  expect(worker.row()?.state).toBe("ended");
  expect(cloud.branches.has(branch)).toBeFalse();
  expect(cloud.has(cloud.branches.get(row.branch!)!, second)).toBeTrue();
  expect([...cloud.delivered]).toEqual([worker.id + " " + first, worker.id + " " + second]);
  expect(cloud.violations).toEqual([]);
});

test("the delivery after a lost reply finds the existing outcome without writing again", async () => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1");
  it.cloud.act(worker.itself, "finishes");
  await it.happens({ what: "tick", crew: ALPHA });
  const blocked = await it.until(/^deliver /);
  await blocked.goesOn("answer lost");
  await blocked.finish();
  expect(worker.isClaimed()).toBeTrue();
  await it.tick(ALPHA);
  expect(it.reached.has("a lost delivery reply was verified")).toBeTrue();
  expect(it.cloud.delivered.size).toBe(1);
  expect(worker.isClaimed()).toBeFalse();
});

test("a stop after a lost deletion lease preserves the later correction for handover", async () => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1"), row = worker.row()!;
  it.cloud.act(worker.itself, "finishes");
  await it.happens({ what: "tick", crew: ALPHA });
  const blocked = await it.until(/^deliver /);
  it.cloud.push(row, { body: "correction", notes: ["Spec-State: done"] });
  await blocked.finish();
  it.store.change(crews => ({ ok: true, value: { ...crews, workers: crews.workers.map(w => w.id === row.id
    ? { ...w, cloud: { ...w.cloud!, leaves: { why: "stopped", by: it.now() } } } : w) } }));
  await it.tick(ALPHA);
  expect(it.cloud.delivered.size).toBe(1);
  expect(it.cloud.branches.has(row.cloud!.branch)).toBeTrue();
  expect(worker.row()?.closing?.stoodDown).toBeTrue();
});

test("takeover while the final note is being sent leaves cleanup to the new owner", async () => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1"), branch = worker.row()!.cloud!.branch;
  it.cloud.act(worker.itself, "finishes");
  await it.happens({ what: "tick", crew: ALPHA });
  await (await it.until(/^deliver /)).goesOn("good");
  const final = await it.until(/^send what was saved/);
  await it.happens({ what: "take over", crew: ALPHA });
  await final.finish();
  expect(it.cloud.branches.has(branch)).toBeTrue();
  expect(worker.isClaimed()).toBeTrue();
  await it.tick(ALPHA);
  expect(worker.row()?.state).toBe("ended");
  expect(it.cloud.branches.has(branch)).toBeFalse();
  expect(it.cloud.delivered.size).toBe(1);
});

test("a correction cannot displace the replacement session or its claim", async () => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1"), row = worker.row()!;
  it.cloud.act(worker.itself, "finishes");
  await it.happens({ what: "tick", crew: ALPHA });
  const delivery = await it.until(/^deliver /);
  it.cloud.push(row, { body: "correction passed", notes: ["Spec-State: done"] });
  const correction = it.cloud.branches.get(row.cloud!.branch);
  await delivery.finish();
  it.giveClaimBack(worker.itself);
  const person = { ...worker.itself, host: "claude" as const, id: "own1", cwd: "/replacement", byHand: true as const };
  it.hosts.sessions.push(person);
  expect(it.claimFor(person, it.plan[0]!)).toBeTrue();
  expect(worker.isClaimed()).toBeFalse();
  await it.happens({ what: "tick", crew: ALPHA });
  await it.jobs.finish(it.jobs.waiting()[0]!.id);
  expect(it.store.read().claims.find(c => c.spec === row.spec && c.phase === row.target)?.session).toStartWith("own");
  expect(it.cloud.branches.get(row.cloud!.branch)).toBe(correction);
  expect(it.cloud.branches.get(row.branch!)).not.toBe(correction);
  expect(it.cloud.delivered.size).toBe(1);
});

test.each(["take over", "pause"] as const)("%s while landing leaves remaining ticks to the next turn", async what => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1");
  it.cloud.act(worker.itself, "finishes");
  await it.happens({ what: "tick", crew: ALPHA });
  const pending = await it.until(/^land /);
  await it.happens({ what, crew: ALPHA });
  await pending.finish();
  expect(it.cloud.ticks()).toEqual([]);
  expect(worker.isClaimed()).toBeTrue();
  await it.tick(ALPHA);
  expect(it.cloud.ticks().map(tick => tick.task)).toEqual(["1.1", "1.2"]);
  expect(worker.isClaimed()).toBeFalse();
});

test.each([false, true])("a peer includes the lane before takeover, lost delivery reply %s", async lost => {
  const it = story(), worker = workerInTheCloud(it, ALPHA, "1"), row = worker.row()!;
  const { cloud } = it, shared = "feat/" + row.spec;
  cloud.shared.add(row.spec);
  cloud.branches.set(shared, row.cloud!.base!);
  cloud.act(worker.itself, "finishes");
  const tip = cloud.branches.get(row.cloud!.branch)!;
  await it.happens({ what: "tick", crew: ALPHA });
  const delivery = await it.until(/^deliver /);
  if (lost) await delivery.goesOn("answer lost");
  else cloud.branches.set(shared, tip);
  delivery.dies();
  cloud.advance(shared);
  const newer = cloud.branches.get(shared);
  expect(worker.isClaimed()).toBeTrue();
  cloud.isInReview = true;
  await it.happens({ what: "take over", crew: ALPHA });
  await it.tick(ALPHA);
  expect(cloud.branches.get(shared)).toBe(newer);
  expect(cloud.has(newer!, tip)).toBeTrue();
  expect(worker.row()?.state).toBe("ended");
  expect(worker.isClaimed()).toBeFalse();
  expect(cloud.tickAttempts).toEqual(["1.1", "1.2"]);
  expect(cloud.sharedPushes).toEqual(lost ? [tip] : []);
  expect(cloud.writes).toEqual([{ worker: row.id, tip, destination: shared }]);
  expect(cloud.attempts.size).toBe(0);
  expect(it.reached.has("a person was asked")).toBeFalse();
  expect(cloud.violations).toEqual([]);
});
