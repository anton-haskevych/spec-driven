import { manageClaim, previewClaim, type ClaimPreview, type ClaimRequest, type ManagedClaimDeps, type Reservation } from "../claims/managed";
import type { Result } from "../core/result";
import { withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";

export interface OwnershipDeps extends Omit<ManagedClaimDeps, "verifyLease"> {
  verifyWriter(verifyLease: VerifyLease): Result<true>;
}

async function withOwnershipLease<T>(
  dir: string, deps: OwnershipDeps, run: (claims: ManagedClaimDeps) => Promise<Result<T>>,
): Promise<Result<T>> {
  try {
    return await withWorkspaceLease(dir, deps.runner, (verifyLease) => run({
      get own() { return deps.own; },
      get holder() { return deps.holder; },
      runner: deps.runner,
      read: () => deps.read(),
      now: () => deps.now(),
      verifyLease() {
        const held = verifyLease();
        if (!held.ok) return held;
        const writer = deps.verifyWriter(verifyLease);
        return writer.ok ? verifyLease() : writer;
      },
    }));
  } catch {
    return { ok: false, reason: "ownership check interrupted; refresh claim and writer evidence" };
  }
}

export function previewOwnership(dir: string, request: ClaimPreview, deps: OwnershipDeps): Promise<Result<Reservation>> {
  return withOwnershipLease(dir, deps, (claims) => previewClaim(dir, structuredClone(request), claims));
}

export function managedOwnership(dir: string, request: ClaimRequest, deps: OwnershipDeps): ReturnType<typeof manageClaim> {
  return withOwnershipLease(dir, deps, (claims) => manageClaim(dir, structuredClone(request), claims));
}
