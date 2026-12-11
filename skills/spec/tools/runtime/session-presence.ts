import { sameSession, sameSource } from "./identity";
import type { SessionRef, SessionSnapshot } from "./sessions";

export function sessionPresence(ref: SessionRef, snapshot: SessionSnapshot): "live" | "absent" | "unknown" {
  if (snapshot.sessions.some((session) => sameSession(ref, session.ref))) return "live";
  const coverage = snapshot.coverage.filter((entry) => sameSource(ref.source, entry.source));
  return coverage.length === 1 && coverage[0]?.state !== "unavailable" ? "absent" : "unknown";
}
