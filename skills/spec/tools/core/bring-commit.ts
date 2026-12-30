import type { Git } from "./git";
import { remoteGit } from "./remote-git";
import { NETWORK } from "./remote-push";

// A partial clone would otherwise fetch the commit to answer.
export function hasCommit(git: Git, sha: string): boolean {
  return git.run(["cat-file", "-e", `${sha}^{commit}`], { env: { GIT_NO_LAZY_FETCH: "1" } }).code === 0;
}

// The hub can know a commit that another clone of this computer read. False: it is not here and the remote gave none.
export function bringCommit(git: Git, sha: string): boolean {
  return hasCommit(git, sha) || remoteGit(git).fetch([sha], NETWORK).code === 0;
}
