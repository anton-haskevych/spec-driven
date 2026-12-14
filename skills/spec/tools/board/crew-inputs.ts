import type { Mainline } from "../mainline/load";
import type { Workspace } from "../workspaces/list";
import { specLayout } from "../pr/groups";
import type { LocalCrewOrigin } from "../crew/local-origin";

// A freshly placed lane may still be exactly at main. Include it in the
// ordinary scan so board placement can inspect it before its first commit.
export function crewPaths(claimed: ReadonlySet<string>, worktrees: readonly Workspace[], mainline: Mainline, crew?: LocalCrewOrigin) {
  if (!crew) return claimed;
  const state = mainline.states.get(crew.spec);
  const plan = mainline.plans.joined(crew.spec);
  if (!state || !plan?.spec.specBranch) return claimed;
  const groups = specLayout(state, plan.spec.specBranch).groups;
  const paths = new Set(claimed);
  for (const tree of worktrees) {
    if ([...groups.values()].some(group => group.base.kind === "spec-branch" && tree.branch === group.branch)) paths.add(tree.path);
  }
  return paths;
}
