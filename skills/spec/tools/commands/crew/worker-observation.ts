import { onDemand } from "../../core/on-demand";
import { existsSync } from "node:fs";
import { read } from "../../hub/open";
import { cloudSight } from "../../crew/cloud-sight";
import { doneTaskIds } from "../../crew/finished-work";
import type { ProjectCrews } from "../../crew/project-crews";
import { readPlansAt } from "../../plan/read-plans";
import type { Worker } from "../../crew/rules/crews";
import { workerObserver, type Seen } from "../../crew/worker-observer";
import type { WorkerWorld } from "../../crew/worker-ports";

const observation = (crews: ProjectCrews, deps: WorkerWorld["deps"]) => ({ deps, store: crews.store, sight: cloudSight(crews.hub, deps.runner) });
export const observeWorkers = (crews: ProjectCrews, deps: WorkerWorld["deps"]) => workerObserver(observation(crews, deps));

// What the hosts say about these workers, for whoever only looks.
export async function seenNow(crews: ProjectCrews, deps: WorkerWorld["deps"], workers: readonly Worker[]): Promise<ReadonlyMap<string, Seen>> {
  const ports = observeWorkers(crews, deps);
  await Promise.all(workers.filter(({ state }) => state === "started").map((worker) => ports.liveness(worker)));
  return ports.seen;
}

export const workerWorld = (crews: ProjectCrews, deps: WorkerWorld["deps"]): WorkerWorld => ({ ...observation(crews, deps), folderOf: folderFinder(crews),
  doneTasks: ({ kind, spec, target }, folder) => doneTaskIds(readPlansAt(folder, deps, deps.now()), folder, { kind, spec, target }) });

// The main folder of a worker's own clone. A person's session belongs to no crew, so any clone of its project will do.
export function folderFinder({ hub, store, commonDir }: ProjectCrews): (worker: Worker) => string | undefined {
  const folders = onDemand(() => existingClones(hub));
  return ({ run, project }) => {
    const own = store.read().runs.find(({ id }) => id === run)?.commonDir ?? commonDir;
    const ofProject = folders().filter((clone) => clone.project === project);
    return (ofProject.find((clone) => clone.commonDir === own) ?? ofProject[0])?.mainDir;
  };
}

function existingClones(hub: ProjectCrews["hub"]) {
  const clones = read(hub, (db) => db.query<{ commonDir: string; mainDir: string; project: string }, []>("SELECT common_dir AS commonDir, main_dir AS mainDir, project FROM clones").all());
  if (!clones.ok) throw Error(clones.reason);
  return clones.value.filter(({ mainDir }) => existsSync(mainDir));
}
