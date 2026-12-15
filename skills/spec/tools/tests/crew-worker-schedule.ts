import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { readWorkerReservations } from "../crew/reservations";
import { scheduleWorkers } from "./support/runtime/codex/worker-schedule";
import { scheduleFixture } from "./codex-worker-start-fixture";
import { offer, unwrap, world } from "./crew-tick-fixture";
import type { TestRepo } from "./git-repo";
import { createTree, type Tree } from "./tree";

export function scheduledWorkerChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  describe.each(["owned", "outcome-unknown"] as const)("scheduled Codex worker %s", state => {
    let repo: TestRepo;
    let linked: string;
    let tree: Tree;
    beforeAll(() => {
      tree = createTree("worker-machine-");
      repo = create("scheduled-worker-");
      linked = repo.addWorktree("second", "second").dir;
    });
    afterAll(() => {
      repo?.cleanup();
      tree?.cleanup();
    });

    function controller(dir: string) {
      const f = scheduleFixture(tree, false, join(repo.dir, ".git"));
      const projectDir = realpathSync(dir);
      Object.assign(f.sample, world(f.job, offer("beta")));
      f.sample.run.caps.workers = 1;
      const run = async () => unwrap(await scheduleWorkers({ ...f.input, projectDir, runner }, f.tick, f.ports));
      const stored = async () => unwrap(await readWorkerReservations({ ...f.ctx, projectDir, runner }));
      return { ...f, run, stored };
    }

    test("another worktree and a restarted controller keep the same slot and never replay a start", async () => {
      const first = controller(repo.dir);
      const second = controller(linked);
      const request = first.ports.request;
      const overlap: string[] = [];
      first.ports.request = async (call, signal) => {
        if (call.method === "thread/start") {
          const [worker] = await second.stored();
          if (worker) overlap.push(worker.state);
          overlap.push(...(await second.run()).map(attempt => attempt.state));
        }
        const result = await request(call, signal);
        if (call.method === "turn/start" && state === "outcome-unknown") throw Error("lost reply");
        return result;
      };
      const attempts = await first.run();
      expect(overlap).toEqual(["outcome-unknown"]);
      expect(attempts.map(a => a.state)).toEqual([state === "owned" ? "owned" : "unconfirmed"]);
      const restarted = controller(linked);
      const saved = await restarted.stored();
      expect(saved).toHaveLength(1);
      const [worker] = saved;
      if (!worker || worker.state !== state) throw Error("unexpected launch state");
      const reservation = "handle" in worker ? worker.handle.reservation : worker.reservation;
      expect(reservation.slot).toBe(1);
      expect(reservation.target).toEqual(first.job.request.target);
      if ("handle" in worker) expect(worker.handle.turn).toBe(first.ack.id);
      expect("handle" in worker ? worker.handle.session : worker.session).toEqual(first.session);
      expect(await restarted.run()).toEqual([]);
      expect(await first.stored()).toEqual(saved);
      expect(first.calls.filter(call => call.method.endsWith("/start"))).toHaveLength(2);
      expect([...second.calls, ...restarted.calls, ...first.launched, ...second.launched, ...restarted.launched]).toEqual([]);
    }, 30_000);
  });
}
