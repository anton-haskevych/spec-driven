import type { StoredSessionClaim } from "../claims/document";
import { readStoredRuntimeClaims, type StoredRuntimeClaimDeps, type StoredRuntimeClaimPlan } from "../claims/read-stored-runtime";
import type { RemoteHeldClaimDocument } from "../claims/remote-joins";
import type { SnapshotHeldClaim } from "../claims/snapshot-status";
import type { Result } from "../core/result";
import { leftIn } from "../claims/left-behind";
import type { LeftBehind } from "../claims/release-rules";
import { indexBoardClaims } from "./claim-index";

export type RuntimeBoardClaim = (SnapshotHeldClaim | RemoteHeldClaimDocument) & { claim: StoredSessionClaim; left?: LeftBehind };

export interface RuntimeBoardClaimInputs extends StoredRuntimeClaimPlan {
  claims: readonly RuntimeBoardClaim[];
  claimsByPhase: ReadonlyMap<string, RuntimeBoardClaim>;
  worktreePaths: readonly string[];
  claimedWorktreePaths: ReadonlySet<string>;
}

export async function loadRuntimeBoardClaimInputs(projectDir: string, deps: StoredRuntimeClaimDeps): Promise<Result<RuntimeBoardClaimInputs>> {
  const plan = await readStoredRuntimeClaims(projectDir, deps);
  if (!plan.ok) return plan;
  const claims = [...plan.value.remote, ...plan.value.local].map((held) => {
    const { claim } = held.document;
    return { ...held, claim, ...(held.status === "closed" && { left: leftIn(claim.workspace, deps.runner) }) };
  });
  return { ok: true, value: {
    ...plan.value, claims, claimsByPhase: indexBoardClaims(claims),
    worktreePaths: plan.value.worktrees.map(({ path }) => path),
    claimedWorktreePaths: new Set(plan.value.local.map(({ document }) => document.claim.workspace)),
  } };
}
