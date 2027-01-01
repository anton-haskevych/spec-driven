import { provenIn } from "../../core/contains-commit";
import type { Env } from "../../core/env";
import { gitAt } from "../../core/git";
import type { Seamed } from "../../core/git-seams";
import { defaultBranch } from "../../sync/default-branch";
import type { CrewDeps } from "../../crew/deps";
import type { PhaseBranch } from "../../crew/land-cloud";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";
import type { Hub } from "../../hub/open";
import { pushGate } from "../../plan/push-gate";
import { pullsOfBranch } from "../../pr/seen-pulls";
import { pullOf, whyCommitsStay } from "../../publish/branch-rules";

// Whoever changes the board or pushes is known by its session. A claim waits for what its own session saved, so what is done
// for a cloud worker is done in its name.

export const inItsName = <Deps extends { env: Env }>(deps: Deps, { session }: Pick<Worker, "session">): Deps =>
  ({ ...deps, env: { ...deps.env, CLAUDE_CODE_SESSION_ID: session, CODEX_THREAD_ID: undefined } });

// Why nothing may go to this branch by itself, though nothing is wrong with the commits. `hasMerge`: whether they contain it.
export function closedBranch(hub: Hub, project: string, branch: string, main: string, hasMerge: (merge: string) => boolean): string | undefined {
  const pulls = pullsOfBranch(hub, project, branch), pull = pulls.ok ? pullOf(pulls.value, main, hasMerge) : undefined;
  if (!pulls.ok) return pulls.reason;
  const why = whyCommitsStay({ branch, main, isYours: true, ...(pull && { pull }) });
  if (why === "quiet") return `${branch} takes no commits`;
  return why && pull ? `PR #${pull.number} of ${branch} is ${pull.state === "OPEN" ? "in review" : "merged"}` : why?.reason;
}

export function phaseBranchOf({ hub, project }: Pick<ProjectCrews, "hub" | "project">, deps: CrewDeps & Seamed, worker: Worker, cwd: string): PhaseBranch {
  const main = defaultBranch(cwd, deps.runner), { branch } = worker, git = gitAt(cwd, deps.runner);
  if (!main || !branch) throw Error(main ? "its phase's branch is not known" : "nobody can tell the default branch");
  return { branch, main, gate: pushGate(cwd, inItsName(deps, worker)), closed: (commit) => closedBranch(hub, project, branch, main, (merge) => provenIn(git, commit, merge)) };
}
