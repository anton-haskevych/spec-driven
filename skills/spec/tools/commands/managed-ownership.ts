import { type ManagedClaimDeps } from "../claims/managed";
import type { Result } from "../core/result";
import { type VerifyLease } from "../workspaces/coordination";

export interface OwnershipDeps extends Omit<ManagedClaimDeps, "verifyLease"> {
  verifyWriter(verifyLease: VerifyLease): Result<true>;
}

