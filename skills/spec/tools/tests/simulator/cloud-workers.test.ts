import { expect, test } from "bun:test";
import { fullCrew, nameOf } from "../../crew/rules/crews";
import { freeSlots, wokenUp } from "../../crew/rules/slots";
import { workerInTheCloud } from "./cloud";
import { computer } from "./computer";
import { apply } from "./events";
import { ALPHA, BETA, story } from "./story";

// One worker in Claude's cloud beside both crews.

test("a cloud worker that waits for an answer keeps its phase and its claim for hours, and all six slots stay for this computer", async () => {
  const it = story(), cloud = workerInTheCloud(it, ALPHA, "1");
  it.cloud.act(cloud.itself, "asks");
  await it.tick(ALPHA);
  const admitted = cloud.row();
  for (let hours = 0; hours < 5; hours++) {
    await it.tick(ALPHA);
    await it.tick(BETA);
    await it.wait(4000);
  }
  expect(cloud.row()).toEqual(admitted);
  expect(admitted).toMatchObject({ session: "cloud-1a2b3c4d", state: "started", cloud: { branch: "cloud/alpha-1-1a2b3c4d", session: "session_01Claude" } });
  expect(cloud.isClaimed()).toBeTrue();
  expect(it.rows("1")).toEqual(["started"]);
  // The crews are allowed seven workers here, and one of alpha's phases is in the cloud.
  expect(freeSlots(it.store.read())).toEqual([]);
  expect(it.store.read().workers.filter(({ slot, state }) => state === "started" && slot !== undefined).map(nameOf)).toHaveLength(6);
});

test("a paused answer stays on its claim until resume, even if the worker disappeared", async () => {
  const it = story(), cloud = workerInTheCloud(it, BETA, "1");
  it.cloud.act(cloud.itself, "asks");
  await it.happens({ what: "pause", crew: BETA });
  it.cloud.act(cloud.itself, "leaves edits");
  await it.tick(BETA);
  it.cloud.questions.answer(it.cloud.questions.open()[0]!);
  await it.wait(3600);
  await it.tick(BETA);
  expect(cloud.itself.told).toEqual([]);
  expect(cloud.isClaimed()).toBeTrue();
  await it.happens({ what: "resume", crew: BETA });
  await it.tick(BETA);
  expect(cloud.itself.told).toEqual([expect.stringContaining("Message 1")]);
  for (const seconds of [2800, 1900, 1900]) {
    await it.wait(seconds);
    await it.tick(ALPHA);
    await it.tick(BETA);
  }
  expect(cloud.isClaimed()).toBeFalse();
});

test("nobody has its row any more: the claim alone keeps its phase", async () => {
  const it = computer(), cloud = workerInTheCloud(it, ALPHA, "1");
  it.store.change((crews) => ({ ok: true, value: { ...crews, workers: [] } }));
  for (const crew of [ALPHA, BETA, ALPHA]) {
    await apply(it, { what: "whole tick", crew });
    it.pass(4_000_000);
  }
  expect(cloud.isClaimed()).toBeTrue();
  expect(it.store.read().workers.filter(({ spec, target }) => spec === "alpha" && target === "1")).toEqual([]);
});

test("a launch that stopped after its claim: the claim goes back, and the phase starts again", async () => {
  const it = story(), cloud = workerInTheCloud(it, ALPHA, "1", { until: "claimed" });
  await it.tick(ALPHA);
  expect(cloud.row()).toMatchObject({ state: "withdrawn", session: cloud.session });
  expect(cloud.isClaimed()).toBeFalse();
  expect(it.rows("1")).toEqual(["withdrawn", "started"]);
});

test("a cloud worker that left is never woken: its session may be over, and nobody reads its branch any more", async () => {
  const it = story(), cloud = workerInTheCloud(it, ALPHA, "1", { until: "claimed" });
  await it.tick(BETA);
  expect(wokenUp(it.store.read(), cloud.row()!, it.now())).toEqual({ ok: false, reason: "the worker on phase 1 of alpha in the cloud is closed for good. Start a new one instead" });
});

test("a crew that has all its workers here, on a computer without a free slot, still gets one in the cloud", async () => {
  const it = story();
  await it.tick(ALPHA);
  await it.tick(BETA);
  const before = it.store.read();
  expect([freeSlots(before), fullCrew(before, it.run(), { kind: "execute" })]).toEqual([[], "this crew has its 4 workers already"]);
  const cloud = workerInTheCloud(it, ALPHA, "5");
  expect(cloud.row()?.slot).toBeUndefined();
  // Whoever waits for a slot keeps its place in line.
  expect(it.store.read().queue).toEqual(before.queue);
});
