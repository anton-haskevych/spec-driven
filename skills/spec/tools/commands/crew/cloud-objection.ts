import { existsSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../../core/git";
import { defaultBranch } from "../../core/run";
import type { CrewDeps } from "../../crew/deps";
import { unseenInCloud } from "../../crew/left-work";
import type { ProjectCrews } from "../../crew/project-crews";
import { loadSettings, SETTINGS_FILE } from "../../playbook/settings";
import { loadWorkspaces } from "../../workspaces/list";
import { briefFor } from "./cloud-steps";
import { closedBranch } from "./in-its-name";
import type { CrewLaunchRequest } from "./launch-request";
import type { Selection } from "./start-check";

// Why a phase can't be built in Claude's cloud, asked before anything is taken.

// The project says that its machine there is ready by naming a file that has to be in it.
export function noCloudSetup(root: string, { runner }: CrewDeps): string | undefined {
  const ready = loadSettings(root, runner).cloud?.ready;
  if (ready !== undefined && existsSync(join(root, ready))) return undefined;
  const missing = ready === undefined ? `${SETTINGS_FILE} names no cloud.ready file` : `${ready}, which cloud.ready names, is not there`;
  return `This project has no cloud setup yet, so nothing was started there (${missing}). Start it here instead?`;
}

interface Asked { root: string; crews: ProjectCrews; deps: CrewDeps; request: CrewLaunchRequest; selection: Selection }

export function cloudObjection({ root, crews: { hub, project }, deps, request: { spec, target, notes }, selection: { branch, tree, mergeBack } }: Asked): string | undefined {
  if (mergeBack) return `${spec} ${target} only has to be merged back, which is done on this computer. Launch it without --cloud`;
  const git = gitAt(root, deps.runner), main = defaultBranch(root, deps.runner), trees = loadWorkspaces(git);
  if (!git.out(["remote", "get-url", "origin"]).ok || !main) return "this project has no origin that a cloud worker could push to";
  if (!trees.ok) return trees.reason;
  const folder = tree ?? trees.value.find((each) => each.branch === branch)?.path;
  const why = closedBranch(hub, project, branch, main) ?? (folder && unseenInCloud(folder, deps.runner));
  if (why) return `${spec} ${target} can't go to the cloud: ${why}`;
  const brief = briefFor(root, deps, { spec, target, branch }, notes);
  return brief.ok ? undefined : `${spec} ${target} can't go to the cloud: ${brief.reason}`;
}
