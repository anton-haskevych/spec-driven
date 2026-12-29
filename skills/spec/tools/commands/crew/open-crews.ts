import type { CrewDeps, CrewObservation } from "../../crew/deps";
import { stillInFiles } from "../../crew/move/move-crews";
import { judgeWorkers } from "../../crew/move/move-ports";
import { projectCrews, type NotMoved, type ProjectCrews } from "../../crew/project-crews";
import { openHub } from "../../hub/open";
import { ownSessionId } from "../../sessions/own";
import { observeWorkers } from "./worker-observation";
import { executionDeps } from "./runtime";

export interface CrewsAtHand {
  crews?: ProjectCrews;
  deps?: CrewDeps;
}

export function inCrews<T>(root: string, { crews, deps = executionDeps() }: CrewsAtHand, work: (crews: ProjectCrews, deps: CrewDeps) => Promise<T>): Promise<T> {
  return crews ? work(crews, deps) : openCrews(root, deps, undefined, async found => work(await inspectedCrews(found, deps), deps));
}

export async function openCrews<T>(root: string, deps: CrewObservation, folder: string | undefined, work: (crews: ProjectCrews) => T | Promise<T>): Promise<T> {
  const hub = openHub(folder);
  if (!hub.ok) throw Error(hub.reason);
  try {
    const found = projectCrews(hub.value, root, deps.runner, () => deps.now().getTime());
    if (!found.ok) throw Error(found.reason);
    return await work(found.value);
  } finally {
    hub.value.close();
  }
}

function lookAgain(crews: ProjectCrews, deps: CrewObservation) {
  const { hub } = crews;
  return stillInFiles({ hub, machineFolder: hub.folder, self: ownSessionId(deps.env), now: () => deps.now().getTime(),
    judge: workers => judgeWorkers(observeWorkers(crews, deps))(workers) }, crews);
}

export async function inspectedCrews(crews: ProjectCrews, deps: CrewObservation): Promise<ProjectCrews> {
  return withOldFiles(crews, deps, await lookAgain(crews, deps));
}

export function withOldFiles(crews: ProjectCrews, deps: CrewObservation, notMoved?: NotMoved): ProjectCrews {
  return notMoved ? { ...crews, notMoved: { ...notMoved, lookAgain: () => lookAgain(crews, deps) } } : crews;
}
