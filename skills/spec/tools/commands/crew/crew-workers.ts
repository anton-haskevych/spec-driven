import { existsSync } from "node:fs";
import { join } from "node:path";
import { stateDirIn } from "../../core/git";
import { read } from "../../hub/open";
import type { LookAfterPorts } from "../../crew/actions/look-after";
import { doneTaskIds } from "../../crew/finished-work";
import type { CrewDeps } from "../../crew/deps";
import { launchPorts, type LaunchWorld, type PlacementsOf } from "../../crew/launch-ports";
import { preparationScope } from "../../crew/pickup-scope";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";
import { workerPorts, type WorkerPorts, type WorkerWorld } from "../../crew/worker-ports";
import type { PlaceFn } from "../../launch/place-for-launch";
import { pluginVersion } from "../../page/process";
import { readLocalPlans } from "../../plan/read-plans";
import { callerContext } from "../../runtime/caller-context";
import { legacyEffect } from "../../runtime/legacy-writer";
import { placeTree } from "../../trees/place";
import { placeDepsFor } from "../../trees/place-system";
import { systemPlaceDeps } from "../trees";

// Everything a crew's command may do about workers, with this computer's hosts, folders and Git.

export type CrewWorkers = Omit<LookAfterPorts, "hostOf"> & WorkerPorts & Pick<PlacementsOf, "placementOf">;

const never = () => { throw Error("this command starts nobody"); };

export function crewWorkers(crews: ProjectCrews, root: string, deps: CrewDeps, launches: Pick<LaunchWorld, "toldTo" | "objection"> = { toldTo: never, objection: never }): CrewWorkers {
  const { store, commonDir } = crews;
  const asked = workerPorts(workerWorld(crews, deps));
  const starts = launchPorts({ deps, store, ...launches, placeTree: placeUnderLease(root, commonDir, deps), briefs: join(stateDirIn(commonDir, "crew"), "briefs"),
    revision: callerContext()?.revision ?? pluginVersion(join(import.meta.dir, "../..")) });
  return Object.assign(asked, starts);
}

// What the hosts say about these workers, for whoever only looks.
export async function seenNow(crews: ProjectCrews, root: string, deps: CrewDeps, workers: readonly Worker[]): Promise<CrewWorkers["seen"]> {
  const ports = crewWorkers(crews, root, deps);
  await Promise.all(workers.filter(({ state }) => state === "started").map((worker) => ports.liveness(worker)));
  return ports.seen;
}

export const workerWorld = (crews: ProjectCrews, deps: CrewDeps): WorkerWorld => ({ deps, store: crews.store, folderOf: folderFinder(crews),
  doneTasks: ({ kind, spec, target }, folder) => doneTaskIds(readLocalPlans(folder, deps, deps.now()), folder, { kind, spec, target }) });

// The main folder of a worker's own clone. A person's session belongs to no crew, so any clone of its project will do.
function folderFinder({ hub, store, commonDir }: ProjectCrews): (worker: Worker) => string | undefined {
  const clones = read(hub, (db) => db.query<{ commonDir: string; mainDir: string; project: string }, []>("SELECT common_dir AS commonDir, main_dir AS mainDir, project FROM clones").all());
  if (!clones.ok) throw Error(clones.reason);
  const there = clones.value.filter(({ mainDir }) => existsSync(mainDir));
  return ({ run, project }) => {
    const own = store.read().runs.find(({ id }) => id === run)?.commonDir ?? commonDir;
    const ofProject = there.filter((clone) => clone.project === project);
    return (ofProject.find((clone) => clone.commonDir === own) ?? ofProject[0])?.mainDir;
  };
}

// Making a folder writes to the clone, so it waits for other writers. Starts of other phases may go on beside it.
function placeUnderLease(root: string, commonDir: string, deps: CrewDeps): PlaceFn {
  const place: PlaceFn = deps.place ?? ((spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(root, systemPlaceDeps())));
  return async (spec, phase, options) => {
    const placed = await legacyEffect(root, deps.runner, () => place(spec, phase, options),
      { scope: () => options.existingOnly ? undefined : preparationScope(commonDir, { spec, phase }), operation: `prepare ${spec} ${phase}` });
    return placed.ok ? placed.value : placed;
  };
}
