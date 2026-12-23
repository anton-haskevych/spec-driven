import { gitAt } from "../../core/git";
import type { Hub } from "../../hub/open";
import { awaitAdmission } from "../../workspaces/admission";
import { withWorkspaceLease } from "../../workspaces/coordination";
import type { Worker } from "../rules/crews";
import { needOf } from "../rules/worker-need";
import { cloneAt, mainFolder } from "../project-crews";
import { appOf } from "../../runtime/identity";
import { workerPorts, type WorkerWorld } from "../worker-ports";
import type { MachinePorts } from "./move-crews";
import type { Judged } from "./settle";

// A session that directs a crew, as its host is asked about a worker.
const directing = (session: string, home: string | undefined): Worker => ({ id: "overseer " + session, project: "", host: appOf(session), kind: "execute", spec: "", target: "", title: "",
  madeAt: 0, state: "ended", session, launch: { ...(home !== undefined && { home }) } });

// The move with the real hosts, folders and locks.
export function movePorts(hub: Hub, world: WorkerWorld, { machineFolder, self }: { machineFolder: string; self?: string }): MachinePorts {
  const { deps } = world;
  const { liveness, measure, now, seen: answers } = workerPorts(world);
  async function judge(worker: Worker): Promise<Judged> {
    const seen = await liveness(worker);
    if (seen.kind === "ended") return { liveness: seen, closing: await measure(worker) };
    return { liveness: seen, need: needOf(answers.get(worker.id) ?? { liveness: seen }) };
  }
  return {
    hub, machineFolder, now, ...(self !== undefined && { self }),
    // One that can't be judged is not running for sure, and nobody says that it ended. So it keeps its place and the
    // others move.
    judge: async (workers) => new Map(await Promise.all(workers.map(async (worker) =>
      [worker.id, await judge(worker).catch((error: unknown): Judged => ({ liveness: { kind: "unknown", reason: String(error) } }))] as const))),
    isOpen: async (session, home) => (await liveness(directing(session, home))).kind === "running",
    exclusively: ({ commonDir }, work) => awaitAdmission("move", () => withWorkspaceLease(mainFolder(commonDir, gitAt(commonDir, deps.runner)), deps.runner, async (verify) => {
      const held = verify();
      return held.ok ? work() : held;
    })),
    cloneAt: (commonDir) => cloneAt(commonDir, deps.runner),
  };
}
