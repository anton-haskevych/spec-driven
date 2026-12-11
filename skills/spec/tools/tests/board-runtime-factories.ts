import type { StoredSessionClaim } from "../claims/document";
import type { ClaimStatus } from "../claims/rules";
import { claimDocument } from "./runtime-claim-factories";

export function runtimeBoardClaim(status: ClaimStatus = "live", overrides: Partial<StoredSessionClaim> = {}) {
  const document = claimDocument(overrides);
  return status === "remote"
    ? { document, claim: document.claim, status, holder: { user: "Anton", host: "desktop" }, sha: "a".repeat(40) }
    : { document, claim: document.claim, status };
}
