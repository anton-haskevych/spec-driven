import { existsSync } from "node:fs";
import { join } from "node:path";
import { originUrl, gitAt } from "../../core/git";
import { defaultBranch } from "../../sync/default-branch";
import type { PhaseState } from "../../core/spec-state";
import { cloudPhaseObjection } from "../../crew/cloud-brief";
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
export function missingSetup(root: string, { runner }: CrewDeps): string | undefined {
  const ready = loadSettings(root, runner).cloud?.ready;
  if (ready !== undefined && existsSync(join(root, ready))) return undefined;
  return `this project has no cloud setup yet (${ready === undefined ? `${SETTINGS_FILE} names no cloud.ready file` : `${ready}, which cloud.ready names, is not there`})`;
}

export function noCloudSetup(root: string, deps: CrewDeps): string | undefined {
  const missing = missingSetup(root, deps);
  return missing && `${missing.replace("this", "This").replace(" (", ", so nothing was started there (")}. Start it here instead?`;
}

type Going = Parameters<typeof briefFor>[3];

// Asked for every phase that is to go there, also one that is still being built here.
export function blockedThere(root: string, { hub, project }: ProjectCrews, deps: CrewDeps, going: Going, phase?: PhaseState): string | undefined {
  const { branch = "" } = going, main = defaultBranch(root, deps.runner);
  if (!originUrl(gitAt(root, deps.runner)).ok || !main) return "this project has no origin that a cloud worker could push to";
  // No folder is chosen yet, so nobody knows the commit.
  const closed = closedBranch(hub, project, branch, main, () => false);
  if (closed) return closed;
  if (phase) return cloudPhaseObjection(going.spec, phase);
  const brief = briefFor(root, root, deps, going, { notes: [], instructions: [] });
  return brief.ok ? undefined : brief.reason;
}

interface Asked { root: string; crews: ProjectCrews; deps: CrewDeps; request: CrewLaunchRequest; selection: Selection & { phase?: PhaseState } }

export function cloudObjection({ root, crews, deps, request: { spec, target }, selection: { branch, tree, mergeBack, phase } }: Asked): string | undefined {
  if (mergeBack) return `${spec} ${target} only has to be merged back, which is done on this computer. Launch it without --cloud`;
  const trees = loadWorkspaces(gitAt(root, deps.runner));
  if (!trees.ok) return trees.reason;
  const folder = tree ?? trees.value.find((each) => each.branch === branch)?.path;
  const why = (folder && existsSync(folder) && unseenInCloud(folder, deps.runner)) || blockedThere(root, crews, deps, { spec, target, branch }, phase);
  return why ? `${spec} ${target} can't go to the cloud: ${why}` : undefined;
}
