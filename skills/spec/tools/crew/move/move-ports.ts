import type { Hub } from "../../hub/open";
import type { Worker } from "../rules/crews";
import { needOf } from "../rules/worker-need";
import { cloneAt } from "../project-crews";
import { appOf } from "../../runtime/identity";
import { workerObserver, measure, type WorkerWorld } from "../worker-ports";
import type { MachinePorts } from "./move-crews";
import { withoutOlderWriters } from "../../old-files/older-writers";
import type { Judged } from "./settle";

// A session that directs a crew, as its host is asked about a worker.
const directing = (session: string, home: string | undefined): Worker => ({ id: "overseer " + session, project: "", host: appOf(session), kind: "execute", spec: "", target: "", title: "",
  madeAt: 0, state: "ended", session, launch: { ...(home !== undefined && { home }) } });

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

// The move with the real hosts, folders and locks.
export function movePorts(hub: Hub, world: WorkerWorld, { machineFolder, self }: { machineFolder: string; self?: string }): MachinePorts {
  const { deps } = world;
  const observer = workerObserver(world);
  return {
    hub, machineFolder, now: () => deps.now().getTime(), ...(self !== undefined && { self }),
    judge: judgeWorkers(observer, worker => measure(world, worker)),
    isOpen: async (session, home) => (await observer.liveness(directing(session, home))).kind === "running",
    exclusively: ({ commonDir }, work) => withoutOlderWriters(commonDir, work),
    cloneAt: (commonDir) => cloneAt(commonDir, deps.runner),
  };
}
