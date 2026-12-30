import type { Git } from "../core/git";
import { storedMain } from "../sync/tips";
import { fromHub } from "../workspaces/clone-hub";

export const NO_DEFAULT_BRANCH = "can't tell the default branch (no origin/HEAD, no gh) — nothing pushed";

// The name that this computer knows. A round reads it from the remote each time, while Git keeps the one from the day the
// repository was cloned.
export function knownDefaultBranch(git: Git): string | undefined {
  const main = fromHub(git, storedMain);
  if (main?.ok && main.value) return main.value.name;
  const head = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  return (head.ok && head.value.replace(/^origin\//, "")) || undefined;
}
