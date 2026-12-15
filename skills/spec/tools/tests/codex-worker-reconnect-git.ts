import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { reconnectCodexWorker } from "./support/runtime/codex/worker-reconnect";
import { reconnectFixture } from "./codex-worker-reconnect-fixture";
import { unwrap } from "./crew-tick-fixture";
import { worldFixture } from "./crew-world-schedule-fixture";
import type { TestRepo } from "./git-repo";
import { createTree } from "./tree";

export function workerReconnectChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  test("a linked controller reconnects once and both checkouts retain a superseded turn", async () => {
    const repo = create("worker-reconnect-");
    const tree = createTree("worker-machine-");
    try {
      const common = join(repo.dir, ".git");
      const controller = (dir: string) => worldFixture(tree, { repo: { common, projectDir: realpathSync(dir), runner } });
      const first = controller(repo.dir);
      const linked = controller(repo.addWorktree("second", "second").dir);
      const [attempt] = unwrap(await first.tick());
      if (attempt?.state !== "owned") throw Error("missing scheduled worker");
      const { reservation } = attempt;
      const native = reconnectFixture(linked);
      const reconnect = () => reconnectCodexWorker(linked.input, reservation, native.ports);
      expect(unwrap(await reconnect())).toMatchObject({ kind: "wait", worker: { handle: {
        session: first.session, turn: first.ack.id, reservation,
      } } });
      native.state.status = "completed";
      expect(unwrap(await reconnect())).toMatchObject({ capacity: "hold", kind: "close-out", verdict: { kind: "ok" } });
      native.state.later = true;
      expect(unwrap(await reconnect())).toMatchObject({ capacity: "hold", worker: { state: "superseded" } });
      const saved = await first.stored();
      expect(saved).toEqual(await linked.stored());
      expect(saved).toMatchObject([{ state: "superseded", handle: { reservation } }]);
      expect(unwrap(await linked.tick())).toBeEmpty();
      expect(linked.calls).toBeEmpty();
      expect(native.calls.filter(c => c.method === "thread/resume")).toHaveLength(1);
    } finally {
      tree.cleanup();
      repo.cleanup();
    }
  }, 30_000);
}
