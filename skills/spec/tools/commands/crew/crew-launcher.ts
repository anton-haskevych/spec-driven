import { join } from "node:path";
import { stateDirIn } from "../../core/git";
import { waitingForDocuments } from "../../hub/document-tables";
import { cloudLaunch } from "../../crew/actions/launch-cloud";
import { reconcileLaunch } from "../../crew/reconcile-launch";
import { unseenInCloud } from "../../crew/left-work";
import type { CrewDeps } from "../../crew/deps";
import { launchPorts, type LaunchWorld, type PlacementsOf } from "../../crew/launch-ports";
import type { ProjectCrews } from "../../crew/project-crews";
import { retryCheckout } from "../../crew/rules/cloud-destination";
import { clashWith, type Worker } from "../../crew/rules/crews";
import type { CrewStore } from "../../crew/actions/worker-row";
import type { PlaceFn } from "../../launch/place-for-launch";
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
    return reason ?? (waitingForDocuments(crews.hub.db, crews.project, worker.spec) ? "waiting for publication" : undefined);
  } };
  const starts = launchPorts({ deps, store, ...checked, placeTree: guardedPlace(root, deps), briefs: join(stateDirIn(commonDir, "crew"), "briefs") });
  const inCloud = cloudLaunch(cloudSteps({ crews, root, mainFolder: asked.folderOf, deps, folder: folderForCloud(starts, deps, store), ...checked }), asked.now);
  return Object.assign(asked, starts, {
    reconcile: (worker: Worker) => reconcileLaunch(crews.hub, root, deps, worker),
    place: (worker: Worker) => (worker.cloud ? inCloud : starts).place(worker),
    request: (worker: Worker, instructions: readonly string[]) => (worker.cloud ? inCloud : starts).request(worker, instructions),
  });
}

// Asked before the claim is taken: somebody can have edited something there since the launch was asked for, or sit there again.
const folderForCloud = ({ folder }: PlacementsOf, { runner }: CrewDeps, store: CrewStore): PlacementsOf["folder"] => async (worker) => {
  const placed = await folder(worker);
  if (!placed.ok) return placed;
  const rows = store.read(), there = { ...worker, ...placed.value };
  const changed = retryCheckout(rows, there);
  if (changed) return { ok: false, reason: changed };
  const edits = unseenInCloud(placed.value.cwd, runner);
  if (edits) return { ok: false, reason: edits, interrupted: placed.value };
  const against = clashWith(rows, there);
  return against === undefined ? placed : { ok: false, reason: against };
};

function guardedPlace(root: string, deps: CrewDeps): PlaceFn {
  const place: PlaceFn = deps.place ?? ((spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(root, systemPlaceDeps())));
  return async (...asked) => {
    const placed = await guardedWrite(() => place(...asked));
    return placed.ok ? placed.value : placed;
  };
}
