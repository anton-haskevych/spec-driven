import type { Result } from "../../core/result";
import type { CrewDeps } from "../../crew/deps";
import { forWorker, type ForWorker } from "../../crew/overseer/worker-instructions";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";
import { workerPorts, type WorkerPorts, type WorkerWorld } from "../../crew/worker-ports";
import { workerWorld } from "./worker-observation";

export type CrewWorkers = WorkerPorts & Pick<WorkerWorld, "folderOf"> & { instructionsFor(worker: Worker): Result<ForWorker> };

export function crewWorkers(crews: ProjectCrews, root: string, deps: CrewDeps): CrewWorkers {
  const world = workerWorld(crews, deps);
  return Object.assign(workerPorts(world), {
    folderOf: world.folderOf,
    instructionsFor: (worker: Worker) => forWorker(crews.hub, root, deps, worker),
  });
}
