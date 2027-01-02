import { contains } from "../core/contains-commit";
import type { Git } from "../core/git";
import { hasCommit, originTip } from "../core/local-commits";
import { pendingSpecDocs } from "../publish/snapshot";
import { ownCommitPaths } from "../workspaces/changes";
import type { BranchHead } from "./lane-facts";
import type { OwnTreeFacts } from "./prune-rules";

export interface Published {
  // The default branch as origin has it.
  main: string;
  // Where the spec's lanes meet, when it has such a branch.
  shared?: string;
  // What it had when its PRs were merged. Origin deletes it then.
  mergedShared: readonly string[];
  // A branch's tip as origin has it now.
  tipOf(branch: string): string | undefined;
}

// Whatever can't be read keeps the folder.
export function ownTreeFacts(git: Git, { branch, head }: BranchHead, { main, shared, mergedShared, tipOf }: Published): OwnTreeFacts {
  const isIn = (sha: string, tip: string) => contains(git, tip, sha) === true;
  const isOnOrigin = [main, ...mergedShared].some((tip) => isIn(head, tip)) || [branch, ...(shared === undefined ? [] : [shared])].some((name) => {
    const tip = tipOf(name);
    return tip !== undefined && isIn(head, tip);
  });
  const lanes = shared === undefined ? undefined : originTip(git, shared);
  return { isOnOrigin, hasUnpublishedDocs: isOnOrigin && hasUnpublishedDocs(git, head, main, [...(lanes?.ok ? [lanes.value] : []), ...mergedShared]) };
}

// A folder cut from the shared branch also has the documents of other lanes. Those are theirs to publish, also after origin
// deleted that branch, so its last known tip will do here.
function hasUnpublishedDocs(git: Git, head: string, main: string, ofLanes: readonly string[]): boolean {
  const own = ownCommitPaths(git, head, [main, ...ofLanes.filter((sha) => hasCommit(git, sha))]), pending = pendingSpecDocs(git, main, head);
  if (!own.ok || !pending.ok) return true;
  const unpublished = new Set([...pending.value.publish, ...pending.value.deleted]);
  return own.value.some((path) => unpublished.has(path));
}
