import { dirname } from "node:path";
import { gitAt } from "../../core/git";
import type { Hub } from "../../hub/open";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { loadWorkspaces } from "../../workspaces/list";
import type { Worker } from "../rules/crews";
import { workerPorts, type WorkerWorld } from "../worker-ports";
import type { CloneFolder, MachinePorts } from "./move-crews";
import type { Judged } from "./settle";

// The move with the real hosts, folders and locks.
export function movePorts(hub: Hub, world: WorkerWorld, { machineFolder, self }: { machineFolder: string; self?: string }): MachinePorts {
  const { deps } = world;
  const { liveness, measure, now } = workerPorts(world);
  async function judge(worker: Worker): Promise<Judged> {
    const seen = await liveness(worker);
    return seen.kind === "ended" ? { liveness: seen, closing: await measure(worker) } : { liveness: seen };
  }
  return {
    hub, machineFolder, now, ...(self !== undefined && { self }),
    // One that can't be judged is not running for sure, and nobody says that it ended. So it keeps its place and the
    // others move.
    judge: async (workers) => new Map(await Promise.all(workers.map(async (worker) =>
      [worker.id, await judge(worker).catch((error: unknown): Judged => ({ liveness: { kind: "unknown", reason: String(error) } }))] as const))),
    exclusively: ({ commonDir }, work) => withWorkspaceLease(mainFolder(commonDir, world), deps.runner, async (verify) => {
      const held = verify();
      return held.ok ? work() : held;
    }),
    cloneAt: (commonDir) => cloneAt(commonDir, world),
  };
}

// Git answers in the common folder as well, also when every checkout of a bare clone lies elsewhere.
function mainFolder(commonDir: string, { deps }: WorkerWorld): string {
  const trees = loadWorkspaces(gitAt(commonDir, deps.runner));
  return (trees.ok && trees.value.find(({ isMain }) => isMain)?.path) || dirname(commonDir);
}

function cloneAt(commonDir: string, world: WorkerWorld): CloneFolder {
  const origin = gitAt(commonDir, world.deps.runner).out(["remote", "get-url", "origin"]);
  return { commonDir, mainDir: mainFolder(commonDir, world), ...(origin.ok && { origin: origin.value }) };
}
