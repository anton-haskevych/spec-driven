import { prClaimGroup } from "../claims/pr-claim";
import { systemClaimsHere } from "../context/claims-here";
import type { Env } from "../core/env";
import { gitAt, type Git } from "../core/git";
import { defaultBranch } from "../sync/default-branch";
import type { PushGate } from "../publish/push";
import { ownSessionId } from "../sessions/own";
import { lostWorkIn } from "../sessions/phase-folders";
import { whyItStays, type Sending } from "../sync/outgoing-commits";
import { sharedBranchSpec } from "../trees/naming";
import { fromHub } from "../workspaces/clone-hub";
import { canonicalPath } from "../workspaces/list";
import { deliveryBranch } from "./docs/pr-doc";
import { DEFAULT_PR_GROUP } from "./docs/default-pr-group";
import type { SpecDoc } from "./docs/spec-doc";
import { holdOn } from "./push-hold";
import type { PlanReadDeps } from "./read-plans";
import { readRelease } from "./release-request";

// Asked before every push. A session that lost its phase pushes nothing from that folder, except documents to main.
// Only a spec's shared branch can be closed, and only its name costs a look at origin.
// `fix`: the PR's worker sends a fix on purpose. A claim, a save or a tick from the same folder moves a sealed branch
// no more than anybody else's.
// `runsHooks`: the push it is asked for runs the project's own hooks.
export function pushGate(projectDir: string, deps: PlanReadDeps & { env?: Env }, { fix = false, cleared = [], runsHooks = true }: Sending & { fix?: boolean } = {}): PushGate {
  return (branch, leaving) => {
    const lost = lostWorkHere(gitAt(projectDir, deps.runner), deps.env ?? process.env);
    if (lost && branch !== defaultBranch(projectDir, deps.runner)) return { reason: lost, lost: true };
    const key = leaving === undefined ? undefined : whyItStays(gitAt(projectDir, deps.runner), leaving, { cleared, runsHooks });
    if (key) return { reason: `${key.what}. ${key.wayOut}`, ...(!key.unchecked && { inCommits: true as const }) };
    const spec = sharedBranchSpec(branch);
    if (spec === undefined) return undefined;
    const read = readRelease(projectDir, gitAt(projectDir, deps.runner), deps, spec);
    return holdOn(read, branch, () => (fix && read.plan && sitsOn(projectDir, read.plan.spec, branch) ? "sitter" : "other"));
  };
}

// Why the work in this folder isn't this session's any more.
export function lostWorkHere(git: Git, env: Env): string | undefined {
  const session = ownSessionId(env), top = session === undefined ? undefined : git.out(["rev-parse", "--show-toplevel"]);
  return session !== undefined && top?.ok ? fromHub(git, (hub, project) => lostWorkIn(hub, project, session, canonicalPath(top.value))) : undefined;
}

// The worker of the final PR: this folder holds its claim, and the branch is still the shared one. Once the merge is
// recorded there is none.
export function sitsOn(projectDir: string, { name, specBranch }: SpecDoc, branch: string): boolean {
  return specBranch !== undefined && deliveryBranch(name, specBranch) === branch
    && systemClaimsHere(projectDir).some((claim) => claim.spec === name && prClaimGroup(claim.phase)?.toLowerCase() === DEFAULT_PR_GROUP);
}
