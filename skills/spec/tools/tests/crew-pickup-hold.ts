import { dirname } from "node:path";
import type { Runner } from "../core/run";
import { reserveWorker } from "../crew/reservations";
import { offer } from "./crew-tick-fixture";

export async function duringReservation(repository: string, runner: Runner) {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const pending = reserveWorker({
    repository, runner, projectDir: dirname(repository), run: "run.md", generation: "another-run",
    ordinary: true, background: true,
    async refresh() {
      entered.resolve();
      await release.promise;
      return { ok: false, reason: "end of overlap" };
    },
  }, { ...offer("other").request, cwd: repository });
  await Promise.race([entered.promise, pending.then(() => { throw Error("reservation never entered"); })]);
  return async () => {
    release.resolve();
    const result = await pending;
    if (result.ok || result.reason !== "end of overlap") throw Error("reservation changed during pickup");
  };
}
