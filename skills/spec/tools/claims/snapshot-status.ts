import { sessionPresence } from "../runtime/session-presence";
import type { SessionSnapshot } from "../runtime/sessions";
import type { ClaimDocument } from "./document";
import { inactiveClaimStatus, type InactiveClaimContext } from "./inactive-status";
import type { ClaimStatus } from "./rules";

export interface SnapshotHeldClaim {
  document: ClaimDocument;
  status: Exclude<ClaimStatus, "remote">;
}

interface SnapshotClaimContext extends InactiveClaimContext {
  snapshot: SessionSnapshot;
}

export function heldClaimsFromSnapshot(documents: readonly ClaimDocument[], context: SnapshotClaimContext): SnapshotHeldClaim[] {
  return documents.map((document) => {
    const presence = sessionPresence(document.claim.ref, context.snapshot);
    return { document, status: presence === "absent" ? inactiveClaimStatus(document.claim, context) : presence };
  });
}
