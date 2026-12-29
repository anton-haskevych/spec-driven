import type { Worker } from "../rules/crews";
import { needOf } from "../rules/worker-need";
import type { workerObserver } from "../worker-observer";
import type { MachinePorts } from "./move-crews";
import type { Judged } from "./settle";

type Observer = ReturnType<typeof workerObserver>;

export function judgeWorkers({ liveness, seen }: Observer, closing?: (worker: Worker) => Promise<NonNullable<Judged["closing"]>>): MachinePorts["judge"] {
  async function judge(worker: Worker): Promise<Judged> {
    const state = await liveness(worker);
    if (state.kind === "ended") return { liveness: state, ...(closing && { closing: await closing(worker) }) };
    return { liveness: state, need: needOf(seen.get(worker.id) ?? { liveness: state }) };
  }
  return async workers => new Map(await Promise.all(workers.map(async worker =>
    [worker.id, await judge(worker).catch((error: unknown): Judged => ({ liveness: { kind: "unknown", reason: String(error) } }))] as const)));
}
