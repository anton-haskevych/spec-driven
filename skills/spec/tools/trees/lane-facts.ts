import type { Git } from "../core/git";
import { isSpecDocPath } from "../core/spec-folders";
import { ownCommitPaths } from "../workspaces/changes";
import type { LaneInfo, LaneTreeFacts } from "./prune-rules";

export interface BranchHead {
  branch: string;
  head: string;
}

// An unreadable answer keeps the tree: not in feat/<spec>, not only spec docs.
export function laneTreeFacts(git: Git, tree: BranchHead, lane: LaneInfo, defaultBranch: string): LaneTreeFacts {
  const inSpecBranch = lane.specBranch !== undefined && git.run(["merge-base", "--is-ancestor", `refs/remotes/origin/${tree.branch}`, `refs/remotes/origin/${lane.specBranch}`]).code === 0;
  return { ...lane, inSpecBranch, onlySpecDocsBeyond: onlySpecDocsBeyond(git, tree, defaultBranch) };
}

// The tree's own commits: not on its lane's pushed name and not on the default branch (the docs snapshot is).
function onlySpecDocsBeyond(git: Git, tree: BranchHead, defaultBranch: string): boolean {
  const beyond = ownCommitPaths(git, tree.head, [`refs/remotes/origin/${tree.branch}`, `refs/remotes/origin/${defaultBranch}`]);
  return beyond.ok && beyond.value.every(isSpecDocPath);
}
