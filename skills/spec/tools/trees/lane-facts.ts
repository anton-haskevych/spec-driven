import type { Git } from "../core/git";
import type { LaneInfo, LaneTreeFacts } from "./prune-rules";

export interface BranchHead {
  branch: string;
  head: string;
}

// Include the checkout itself. An unpublished documentation commit or merge
// resolution is just as local as any other commit beyond the destination.
export function laneTreeFacts(git: Git, tree: BranchHead, lane: LaneInfo, destination?: string): LaneTreeFacts {
  if (!destination) return { ...lane, published: false };
  const check = lane.mergedPr !== undefined
    ? ["merge-base", "--is-ancestor", tree.head, destination]
    : ["rev-list", "-1", tree.head, "refs/remotes/origin/" + tree.branch, "--not", destination];
  const result = git.run(["--no-replace-objects", ...check]);
  return { ...lane, published: result.code === 0 && !result.stderr && !result.stdout };
}
