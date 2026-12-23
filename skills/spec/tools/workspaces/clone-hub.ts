import { gitCommonDir, type Git } from "../core/git";
import { openHub, type Hub } from "../hub/open";
import { projectOf } from "../hub/project-id";

// What the hub knows about this clone's project. Undefined when there is no hub to ask, or no origin.
export function fromHub<T>(git: Git, look: (hub: Hub, project: string) => T): T | undefined {
  const origin = git.out(["remote", "get-url", "origin"]);
  const common = gitCommonDir(git);
  if (!origin.ok || !common.ok) return undefined;
  const hub = openHub();
  if (!hub.ok) return undefined;
  try {
    return look(hub.value, projectOf(origin.value, common.value).id);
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
