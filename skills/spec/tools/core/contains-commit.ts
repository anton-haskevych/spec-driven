import type { Git } from "./git";
import { hasCommit } from "./local-commits";

// A failed command also answers "no" here.
export function containsCommit(git: Git, tip: string, commit: string): boolean {
  return tip === commit || contains(git, tip, commit) === true;
}

// "unknown": this clone lacks one of the two.
export function contains(git: Git, tip: string, commit: string): boolean | "unknown" {
  const { code } = git.run(["--no-replace-objects", "merge-base", "--is-ancestor", commit, tip]);
  return code === 0 || (code === 1 ? false : "unknown");
}

// Only a proven "yes". A partial clone would fetch a commit that it lacks to answer.
export const provenIn = (git: Git, tip: string, commit: string): boolean => hasCommit(git, commit) && containsCommit(git, tip, commit);
