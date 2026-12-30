import type { Git } from "./git";
import { hasCommit } from "./local-commits";
import { remoteGit } from "./remote-git";
import { NETWORK } from "./remote-push";

// The hub can know a commit that another clone of this computer read. False: it is not here and the remote gave none.
export function bringCommit(git: Git, sha: string): boolean {
  return hasCommit(git, sha) || remoteGit(git).fetch([sha], NETWORK).code === 0;
}
