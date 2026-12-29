import { expect, test } from "bun:test";
import { workerInTheCloud } from "./cloud";
import { computer } from "./computer";
import { ALPHA } from "./story";

test("a slow lane leaves the next delivery and the start it unlocks free to run", async () => {
  const world = computer();
  const a = workerInTheCloud(world, ALPHA, "1"), b = workerInTheCloud(world, ALPHA, "2");
  world.cloud.act(a.itself, "finishes");
  world.cloud.act(b.itself, "finishes");
  const job = await world.tick(ALPHA);
  const stalled = "deliver alpha execute 1";
  while (job.state === "waiting" && job.call !== stalled) await world.jobs.advance(job.id);
  expect(job.call).toBe(stalled);
  await world.jobs.except(job.id, stalled);
  expect(b.row()?.state).toBe("ended");
  expect(a.isClaimed()).toBeTrue();
  expect(world.hosts.sessions.some(s => s.title === "alpha execute 3")).toBeTrue();
  await world.jobs.finish(job.id);
  expect(a.row()?.state).toBe("ended");
  expect(world.violations).toEqual([]);
});
