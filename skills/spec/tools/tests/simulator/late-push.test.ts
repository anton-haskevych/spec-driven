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
