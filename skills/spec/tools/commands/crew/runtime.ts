import { claudeAt, workerHosts } from "./worker-hosts";
import { systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { sweepFolders } from "../../trees/sweep";

export function executionDeps(): CrewDeps {
  const deps = systemCrewDeps(workerHosts);
  return { ...deps, claudeAt, sweepFolders: (root) => sweepFolders(root, deps) };
}
