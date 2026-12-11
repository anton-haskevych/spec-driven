import type { StoredSessionClaim } from "../claims/document";
import type { ClaimStatus } from "../claims/rules";
import { sameSession } from "../runtime/identity";
import type { RuntimeSession, SessionSnapshot } from "../runtime/sessions";
import type { BoardInputs } from "./inputs";
import { attributeSessionWork, type SessionAttribution, type SessionAttributionScope } from "./session-attribution";

export interface RuntimeClaimView {
  claim: StoredSessionClaim;
  status: ClaimStatus;
}

export interface RuntimeAttributionInputs extends SessionAttributionScope, Pick<BoardInputs, "sessionDocs" | "thisHost" | "joinedActivity"> {
  snapshot: SessionSnapshot;
  claims: readonly RuntimeClaimView[];
}

// Use the entire focus set before filtering by person, owner or row. A document names a spec, never a claim.
export function attributeRuntimeSessions(inputs: RuntimeAttributionInputs, focusSpecs: ReadonlySet<string>): SessionAttribution<RuntimeSession> {
  const here = inputs.thisHost.toLowerCase();
  const registeredSpec = ({ ref }: RuntimeSession) =>
    inputs.claims.find((held) => held.status !== "remote" && sameSession(held.claim.ref, ref))?.claim.spec
    ?? inputs.sessionDocs.find((doc) => doc.host.toLowerCase() === here && sameSession(doc.ref, ref))?.spec;
  return attributeSessionWork(inputs.snapshot.sessions, inputs, focusSpecs, registeredSpec, inputs.joinedActivity);
}
