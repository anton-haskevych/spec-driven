import { gitCommonDir, type Git } from "../core/git";
import { openHub, type Hub } from "../hub/open";
import { projectOf } from "../hub/project-id";

// For a command that changed the remote and tells the hub. The change has landed whatever happens here, and the next
// round brings what is missing, so a hub that can't be used is no failure.
export function tellHub(git: Git, tell: (hub: Hub, project: string) => unknown): void {
  try {
    const origin = git.out(["remote", "get-url", "origin"]);
    const common = gitCommonDir(git);
    if (!origin.ok || !common.ok) return;
    const hub = openHub();
    if (!hub.ok) return;
    try {
      tell(hub.value, projectOf(origin.value, common.value).id);
    } finally {
      hub.value.close();
    }
  } catch {
    return;
  }
}
