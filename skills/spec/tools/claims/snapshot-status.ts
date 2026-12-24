import { cloudLaunch, crewId, sameSession, sameSource } from "../runtime/identity";
import { livenessOf, type Liveness, type WorkerFacts } from "../runtime/liveness";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import type { ClaimDocument } from "./document";
import { inactiveClaimStatus, type InactiveClaimContext } from "./inactive-status";
import type { ClaimStatus } from "./rules";

export interface SnapshotHeldClaim {
  document: ClaimDocument;
  status: Exclude<ClaimStatus, "remote">;
}

interface SnapshotClaimContext extends InactiveClaimContext {
  snapshot: SessionSnapshot;
  // What is known about some sessions already, by their crew id.
  judged?: ReadonlyMap<string, Liveness>;
}

// Only Claude lists every session it has. A Codex thread is also unloaded while it waits.
function sessionFacts(ref: SessionRef, { sessions, coverage }: SessionSnapshot): WorkerFacts {
  const listed = sessions.some((session) => sameSession(ref, session.ref));
  if (ref.source.runtime === "codex") return { runtime: "codex", turn: listed ? "running" : { unread: "its thread is not loaded" } };
  if (cloudLaunch(ref.id) !== undefined) return { runtime: "claude-cloud", pushes: { unread: "it runs in the cloud" } };
  const covered = coverage.filter(({ source }) => sameSource(ref.source, source));
  const complete = covered.length === 1 && covered[0]?.state !== "unavailable";
  return { runtime: "claude", job: "none", process: listed ? "live" : complete ? "none" : { unread: "the session list is incomplete" }, justSent: false };
}

export function heldClaimsFromSnapshot(documents: readonly ClaimDocument[], context: SnapshotClaimContext): SnapshotHeldClaim[] {
  return documents.map((document) => {
    const { ref } = document.claim;
    const { kind } = context.judged?.get(crewId(ref)) ?? livenessOf(sessionFacts(ref, context.snapshot));
    return { document, status: kind === "ended" ? inactiveClaimStatus(document.claim, context) : kind === "running" ? "live" : "unknown" };
  });
}
