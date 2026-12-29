import { claudeAt, cloudAt, overseerChat, workerHosts } from "./worker-hosts";
import { systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { sweepFolders } from "../../trees/sweep";

export function executionDeps(): CrewDeps {
  const deps = systemCrewDeps(workerHosts, overseerChat);
  return { ...deps, carryRunner: deps.asyncRunner, claudeAt, cloudAt, sweepFolders: (root) => sweepFolders(root, deps) };
}
