import { join } from "node:path";
import { stateDirIn } from "../../core/git";
import { pendingDocumentWork } from "../../hub/document-tables";
import { cloudLaunch } from "../../crew/actions/launch-cloud";
import { reconcileLaunch } from "../../crew/reconcile-launch";
import type { CrewDeps } from "../../crew/deps";
import { launchPorts, type LaunchWorld, type PlacementsOf } from "../../crew/launch-ports";
import type { ProjectCrews } from "../../crew/project-crews";
import { type Worker } from "../../crew/rules/crews";
import { staleLine, type PlaceFn } from "../../launch/place-for-launch";
import { guardedWrite } from "../../runtime/write-guard";
import { placeTree } from "../../trees/place";
import { placeDepsFor } from "../../trees/place-system";
import { systemPlaceDeps } from "../trees";
import { cloudSteps } from "./cloud-steps";
import { crewWorkers, type CrewWorkers } from "./crew-workers";

export type CrewLauncher = CrewWorkers & PlacementsOf;

export function crewLauncher(crews: ProjectCrews, root: string, deps: CrewDeps, launches: Pick<LaunchWorld, "toldTo" | "objection">): CrewLauncher {
  const { store, commonDir } = crews;
  const asked = crewWorkers(crews, root, deps);
  const checked: typeof launches = { ...launches, async objection(worker, remember) {
    const reason = await launches.objection(worker, remember);
    return reason ?? (pendingDocumentWork(crews.hub.db, crews.project, worker.spec) ? "waiting for publication" : undefined);
  } };
  const starts = launchPorts({ deps, store, ...checked, placeTree: guardedPlace(root, deps), briefs: join(stateDirIn(commonDir, "crew"), "briefs") });
  const inCloud = cloudLaunch(cloudSteps({ crews, root, mainFolder: asked.folderOf, deps, folder: starts.folder, lacks: (worker) => staleLine(starts.placementOf(worker)), ...checked }), asked.now);
  return Object.assign(asked, starts, {
    reconcile: (worker: Worker) => reconcileLaunch(crews.hub, root, deps, worker),
    place: (worker: Worker) => (worker.cloud ? inCloud : starts).place(worker),
    request: (worker: Worker, instructions: readonly string[]) => (worker.cloud ? inCloud : starts).request(worker, instructions),
  });
}

function guardedPlace(root: string, deps: CrewDeps): PlaceFn {
  const place: PlaceFn = deps.place ?? ((spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(root, systemPlaceDeps())));
  return async (...asked) => {
    const placed = await guardedWrite(() => place(...asked));
    return placed.ok ? placed.value : placed;
  };
}
