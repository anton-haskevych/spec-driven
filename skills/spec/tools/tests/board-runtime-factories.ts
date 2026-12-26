import type { BoardInputs } from "../board/inputs";
import type { RuntimeBoardInputs } from "../board/load";
import { indexBoardClaims } from "../board/claim-index";
import type { StoredSessionClaim } from "../claims/document";
import type { ClaimStatus } from "../claims/rules";
import { claimDocument } from "./runtime-claim-factories";

export function runtimeBoardClaim(status: ClaimStatus = "live", overrides: Partial<StoredSessionClaim> = {}) {
  const document = claimDocument(overrides);
  return status === "remote"
    ? { document, claim: document.claim, status, holder: { user: "Anton", host: "desktop" }, sha: "a".repeat(40) }
    : { document, claim: document.claim, status };
}

export function runtimeInputs(base: BoardInputs, overrides: Partial<RuntimeBoardInputs> = {}): RuntimeBoardInputs {
  const { sessions, claims, ownSessionId, ...project } = base;
  return { ...project, snapshot: { sessions: [], coverage: [] }, claims: [], documents: [], remoteDocuments: [],
    claimsByPhase: indexBoardClaims(overrides.claims ?? []), worktrees: [], claimedWorktreePaths: new Set(),
    baseStates: base.states, local: [], remote: [], ...overrides };
}
