import { isAbsolute } from "node:path";
import type { Result } from "../core/result";
import { canonicalPath } from "../workspaces/list";
import { sameSource, sessionKey, sourceKey } from "./identity";
import type { RuntimeSession, SessionSnapshot, SourceRef } from "./sessions";

export interface SessionReader {
  source: SourceRef;
  read(observedAt: string): Promise<SessionSnapshot>;
}

// Persisted local evidence can require coverage, never select an endpoint or grant a reader.
export async function readSessionSnapshot(
  readers: readonly SessionReader[], observedAt: string, persisted: readonly SourceRef[] = [],
): Promise<Result<SessionSnapshot>> {
  const configured = new Set(readers.map((reader) => sourceKey(reader.source)));
  if (configured.size !== readers.length) return { ok: false, reason: "duplicate execution source configuration" };
  const snapshots = await Promise.all(readers.map((reader) => readSource(reader, observedAt)));
  const coverage = snapshots.flatMap((snapshot) => snapshot.coverage);
  for (const source of persisted) {
    const key = sourceKey(source);
    if (configured.has(key)) continue;
    configured.add(key);
    coverage.push({ source, state: "unavailable", reason: "persisted session source has no configured reader" });
  }
  return { ok: true, value: { sessions: snapshots.flatMap((snapshot) => snapshot.sessions), coverage } };
}

function consistent(session: RuntimeSession, source: SourceRef): boolean {
  return isAbsolute(session.cwd) && sameSource(session.ref.source, source)
    && [session.parent, session.continuation].every((ref) => !ref || sameSource(ref.source, source));
}

function canonicalSession(session: RuntimeSession): RuntimeSession {
  const cwd = canonicalPath(session.cwd);
  return cwd === session.cwd ? session : { ...session, cwd };
}

async function readSource(reader: SessionReader, observedAt: string): Promise<SessionSnapshot> {
  const unavailable = (reason: string): SessionSnapshot => ({
    sessions: [], coverage: [{ source: reader.source, state: "unavailable", reason }],
  });
  try {
    const snapshot = await reader.read(observedAt);
    const coverage = snapshot.coverage.length === 1 ? snapshot.coverage[0] : undefined;
    if (!coverage || !sameSource(coverage.source, reader.source)
      || !snapshot.sessions.every((session) => consistent(session, reader.source))
      || new Set(snapshot.sessions.map((session) => sessionKey(session.ref))).size !== snapshot.sessions.length
      || (coverage.state === "verified-absent" && snapshot.sessions.length > 0)) {
      return unavailable("session source returned inconsistent observations");
    }
    return { sessions: snapshot.sessions.map(canonicalSession), coverage: snapshot.coverage };
  } catch {
    return unavailable("session source read failed");
  }
}
