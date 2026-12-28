import { existsSync } from "node:fs";
import { join } from "node:path";
import { stateDirIn } from "../../core/git";
import type { Result } from "../../core/result";
import { waitingForDocuments } from "../../hub/document-tables";
import { read } from "../../hub/open";
import type { LookAfterPorts } from "../../crew/actions/look-after";
import { cloudLaunch } from "../../crew/actions/launch-cloud";
import { cloudSight } from "../../crew/cloud-sight";
import { unseenInCloud } from "../../crew/left-work";
import { doneTaskIds } from "../../crew/finished-work";
import type { CrewDeps } from "../../crew/deps";
import { launchPorts, type LaunchWorld, type PlacementsOf } from "../../crew/launch-ports";
import { forWorker, type ForWorker } from "../../crew/overseer/worker-instructions";
import type { ProjectCrews } from "../../crew/project-crews";
import { clashWith, type Worker } from "../../crew/rules/crews";
import type { CrewStore } from "../../crew/actions/worker-row";
import { workerPorts, type WorkerPorts, type WorkerWorld } from "../../crew/worker-ports";
import type { PlaceFn } from "../../launch/place-for-launch";
import { readLocalPlans } from "../../plan/read-plans";
import { guardedWrite } from "../../runtime/write-guard";
import { placeTree } from "../../trees/place";
import { placeDepsFor } from "../../trees/place-system";
import { systemPlaceDeps } from "../trees";
import { cloudSteps } from "./cloud-steps";

// Everything a crew's command may do about workers, with this computer's hosts, folders and Git.

export type CrewWorkers = Omit<LookAfterPorts, "hostOf" | "instructionsFor"> & WorkerPorts & Pick<PlacementsOf, "placementOf"> & { instructionsFor(worker: Worker): Result<ForWorker> };

const never = () => { throw Error("this command starts nobody"); };

export function crewWorkers(crews: ProjectCrews, root: string, deps: CrewDeps, launches: Pick<LaunchWorld, "toldTo" | "objection"> = { toldTo: never, objection: never }): CrewWorkers {
  const { store, commonDir } = crews;
  const world = workerWorld(crews, deps), asked = workerPorts(world);
  const checked = {...launches, async objection(worker:Worker) {
    const reason = await launches.objection(worker);
    return reason ?? (waitingForDocuments(crews.hub.db,crews.project,worker.spec) ? "waiting for publication" : undefined);
  }};
  const starts = launchPorts({ deps, store, ...checked, placeTree: guardedPlace(root, deps), briefs: join(stateDirIn(commonDir, "crew"), "briefs") });
  const inCloud = cloudLaunch(cloudSteps({ crews, root, mainFolder: world.folderOf, deps, folder: folderForCloud(starts, deps, store), ...checked }), asked.now);
  return Object.assign(asked, starts, {
    place: (worker: Worker) => (worker.cloud ? inCloud : starts).place(worker),
    request: (worker: Worker, instructions: readonly string[]) => (worker.cloud ? inCloud : starts).request(worker, instructions),
    instructionsFor: (worker: Worker) => forWorker(crews.hub, root, deps, worker),
  });
}

// Asked before the claim is taken: somebody can have edited something there since the launch was asked for, or sit there again.
const folderForCloud = ({ folder }: PlacementsOf, { runner }: CrewDeps, store: CrewStore): PlacementsOf["folder"] => async (worker) => {
  const placed = await folder(worker);
  const against = placed.ok ? unseenInCloud(placed.value.cwd, runner) ?? clashWith(store.read(), { ...worker, cwd: placed.value.cwd }) : undefined;
  return against === undefined ? placed : { ok: false, reason: against };
};

// What the hosts say about these workers, for whoever only looks.
export async function seenNow(crews: ProjectCrews, root: string, deps: CrewDeps, workers: readonly Worker[]): Promise<CrewWorkers["seen"]> {
  const ports = crewWorkers(crews, root, deps);
  await Promise.all(workers.filter(({ state }) => state === "started").map((worker) => ports.liveness(worker)));
  return ports.seen;
}

export const workerWorld = (crews: ProjectCrews, deps: CrewDeps): WorkerWorld => ({ deps, store: crews.store, sight: cloudSight(crews.hub, deps.runner), folderOf: folderFinder(crews),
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

function guardedPlace(root: string, deps: CrewDeps): PlaceFn {
  const place: PlaceFn = deps.place ?? ((spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(root, systemPlaceDeps())));
  return async (...asked) => {
    const placed = await guardedWrite(() => place(...asked));
    return placed.ok ? placed.value : placed;
  };
}
