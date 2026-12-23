import { prClaimGroup } from "../claims/pr-claim";
import { systemClaimsHere } from "../context/claims-here";
import { gitAt } from "../core/git";
import type { PushGate } from "../publish/push";
import { sharedBranchSpec } from "../trees/naming";
import { deliveryBranch } from "./docs/pr-doc";
import { DEFAULT_PR_GROUP } from "./docs/default-pr-group";
import type { SpecDoc } from "./docs/spec-doc";
import { holdOn } from "./push-hold";
import type { PlanReadDeps } from "./read-plans";
import { readRelease } from "./release-request";

// Asked before every push. Only a spec's shared branch can be closed, and only its name costs a look at origin.
// `fix`: the PR's worker sends a fix on purpose. A claim, a save or a tick from the same folder moves a sealed branch
// no more than anybody else's.
export function pushGate(projectDir: string, deps: PlanReadDeps, { fix = false } = {}): PushGate {
  return (branch) => {
    const spec = sharedBranchSpec(branch);
    if (spec === undefined) return undefined;
    const read = readRelease(projectDir, gitAt(projectDir, deps.runner), deps, spec);
    return holdOn(read, branch, () => (fix && read.plan && sitsOn(projectDir, read.plan.spec, branch) ? "sitter" : "other"));
  };
}

// The worker of the final PR: this folder holds its claim, and the branch is still the shared one. Once the merge is
// recorded there is none.
export function sitsOn(projectDir: string, { name, specBranch }: SpecDoc, branch: string): boolean {
  return specBranch !== undefined && deliveryBranch(name, specBranch) === branch
    && systemClaimsHere(projectDir).some((claim) => claim.spec === name && prClaimGroup(claim.phase)?.toLowerCase() === DEFAULT_PR_GROUP);
}
