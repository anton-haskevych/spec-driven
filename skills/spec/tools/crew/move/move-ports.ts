import type { Hub } from "../../hub/open";
import type { Worker } from "../rules/crews";
import { cloneAt } from "../project-crews";
import { appOf } from "../../runtime/identity";
import { workerObserver } from "../worker-observer";
import { measure, type WorkerWorld } from "../worker-ports";
import type { MachinePorts } from "./move-crews";
import { withoutOlderWriters } from "../../old-files/older-writers";
import { judgeWorkers } from "./judge-workers";

// A session that directs a crew, as its host is asked about a worker.
const directing = (session: string, home: string | undefined): Worker => ({ id: "overseer " + session, project: "", host: appOf(session), kind: "execute", spec: "", target: "", title: "",
  madeAt: 0, state: "ended", session, launch: { ...(home !== undefined && { home }) } });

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
