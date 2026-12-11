import type { ClaimDocument, StoredSessionClaim } from "../claims/document";
import type { RuntimeSession, SessionRef } from "../runtime/sessions";

export const claudeSource = { runtime: "claude", key: "fixture-home" } as const;
export const codexSource = { runtime: "codex", key: "fixture-daemon" } as const;
export const otherCodexSource = { runtime: "codex", key: "other-daemon" } as const;
export const claimant: SessionRef = { source: codexSource, id: "same" };

export function runtimeSession(ref: SessionRef = claimant, overrides: Partial<RuntimeSession> = {}): RuntimeSession {
  return { ref, cwd: "/repo", status: "idle", observedAt: "2026-11-09T12:00:00Z",
    changedAt: "2026-11-09T12:00:00Z", changedFrom: "updatedAt", ...overrides };
}

export function claimDocument(overrides: Partial<StoredSessionClaim> = {}): ClaimDocument {
  const claim: StoredSessionClaim = { spec: "alpha", phase: "1", workspace: "/repo", claimedAt: "now", ref: claimant, ...overrides };
  return { claim, record: { schemaVersion: 1, ...claim, extension: { preserve: true } } };
}
