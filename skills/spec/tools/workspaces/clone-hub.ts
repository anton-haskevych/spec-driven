import { gitCommonDir, type Git } from "../core/git";
import type { Result } from "../core/result";
import { openHub, type Hub } from "../hub/open";
import { projectOf } from "../hub/project-id";

// Without an origin the clone itself is the project.
export function cloneHere(git: Git): Result<{ project: string; commonDir: string }> {
  const common = gitCommonDir(git);
  const origin = git.out(["remote", "get-url", "origin"]);
  return common.ok ? { ok: true, value: { project: projectOf(origin.ok ? origin.value : undefined, common.value).id, commonDir: common.value } } : common;
}

// Undefined: this clone has no origin.
export function projectHere(git: Git): { project: string; commonDir: string } | undefined {
  const origin = git.out(["remote", "get-url", "origin"]);
  const common = gitCommonDir(git);
  return origin.ok && common.ok ? { project: projectOf(origin.value, common.value).id, commonDir: common.value } : undefined;
}

// What the hub knows about this clone's project. Undefined when there is no hub to ask, or no origin.
export function fromHub<T>(git: Git, look: (hub: Hub, project: string) => T): T | undefined {
  const here = projectHere(git);
  const hub = here && openHub();
  if (!hub?.ok) return undefined;
  try {
    return look(hub.value, here!.project);
  } finally {
    hub.value.close();
  }
}

// For a command that changed the remote and tells the hub. The change has landed whatever happens here, and the next
// round brings what is missing, so a hub that can't be used is no failure.
export function tellHub(git: Git, tell: (hub: Hub, project: string) => unknown): void {
  try {
    fromHub(git, tell);
  } catch {
    return;
  }
}
