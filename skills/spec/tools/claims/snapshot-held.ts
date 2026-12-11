import { rowKey } from "../board/phase-keys";
import { sameSession } from "../runtime/identity";
import { sessionPresence } from "../runtime/session-presence";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import { sessionLabel } from "../sessions/label";
import type { HeldPhases } from "./live";

export interface SessionPhaseClaim {
  spec: string;
  phase: string;
  ref: SessionRef;
  sessionName?: string;
}

interface HeldSnapshot {
  own: SessionRef;
  snapshot: SessionSnapshot;
}

export function heldPhasesFromSnapshot(claims: readonly SessionPhaseClaim[], context: HeldSnapshot): HeldPhases {
  const held = claims.filter((claim) => !sameSession(claim.ref, context.own) && sessionPresence(claim.ref, context.snapshot) !== "absent");
  return new Map(held.map((claim) => [rowKey(claim), sessionLabel(claim.sessionName, claim.ref.id)]));
}
