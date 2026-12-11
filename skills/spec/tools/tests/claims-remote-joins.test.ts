import { expect, test } from "bun:test";
import type { RemoteClaimDocument } from "../claims/remote-documents";
import { joinRemoteClaims } from "../claims/remote-joins";
import type { SnapshotHeldClaim } from "../claims/snapshot-status";
import { heldClaimsFromSnapshot } from "../claims/snapshot-status";
import type { SessionRef } from "../runtime/sessions";
import { claimDocument, claimant, claudeSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

const holder = { user: "Anton", host: "laptop" };
const local: SnapshotHeldClaim = { document: claimDocument(), status: "live" };
const remote = (ref: SessionRef = claimant, overrides: Partial<RemoteClaimDocument> = {}): RemoteClaimDocument => ({
  document: claimDocument({ ref }), holder, sha: "a".repeat(40), ...overrides,
});
const read = (...documents: RemoteClaimDocument[]) => ({ ok: true as const, value: documents });

test("an exact target, host/user and qualified session mirror leaves the local row intact", () => {
  const result = joinRemoteClaims([local], read(remote()), holder);
  expect(result).toEqual({ ok: true, value: { local: [local], remote: [] } });
  expect(result.ok && result.value.local[0]).toBe(local);
});

test("equal IDs across runtime/source/host/user boundaries are distinct remote owners", () => {
  for (const document of [
    remote({ source: claudeSource, id: claimant.id }), remote({ source: otherCodexSource, id: claimant.id }),
    remote({ ...claimant, id: "other" }), remote(claimant, { holder: { ...holder, host: "desktop" } }),
    remote(claimant, { holder: { ...holder, user: "Taras" } }),
  ]) {
    const result = joinRemoteClaims([local], read(document), holder);
    expect(result).toEqual({ ok: true, value: { local: [], remote: [{ ...document, status: "remote" }] } });
    expect(result.ok && result.value.remote[0]?.document).toBe(document.document);
  }
});

test("the same owner on another target stays remote without suppressing local work", () => {
  for (const document of [remote(claimant, { document: claimDocument({ phase: "2" }) }),
    remote(claimant, { document: claimDocument({ spec: "beta" }) })]) {
    expect(joinRemoteClaims([local], read(document), holder)).toEqual({
      ok: true, value: { local: [local], remote: [{ ...document, status: "remote" }] },
    });
  }
});

test("a takeover affects only its target and keeps other local statuses and raw documents", () => {
  const unknown: SnapshotHeldClaim = { document: claimDocument({ phase: "2" }), status: "unknown" };
  const closed: SnapshotHeldClaim = { document: claimDocument({ spec: "beta" }), status: "closed" };
  const takeover = remote({ source: claudeSource, id: "same" });
  const result = joinRemoteClaims([local, unknown, closed], read(takeover), holder);
  expect(result.ok && result.value.local).toEqual([unknown, closed]);
  expect(result.ok && result.value.local[0]).toBe(unknown);
  expect(result.ok && result.value.local[1]).toBe(closed);
  expect(local.document.record.extension).toEqual({ preserve: true });
});

test("remote absence never reclassifies local evidence and unavailable remote input refuses", () => {
  for (const status of ["live", "unknown", "closed", "gone", "done"] as const) {
    const row = { ...local, status };
    const result = joinRemoteClaims([row], read(), holder);
    expect(result.ok && result.value.local[0]).toBe(row);
  }
  expect(joinRemoteClaims([local], { ok: false, reason: "unreadable remote schema" }, holder))
    .toEqual({ ok: false, reason: "unreadable remote schema" });
});

test("a remote owner remains remote with complete local absence or failed local coverage", () => {
  const document = remote({ source: otherCodexSource, id: "same" });
  for (const snapshot of [
    { sessions: [], coverage: [{ source: claimant.source, state: "complete" as const }] },
    { sessions: [runtimeSession()], coverage: [{ source: otherCodexSource, state: "unavailable" as const, reason: "offline" }] },
  ]) {
    const locals = heldClaimsFromSnapshot([local.document], { snapshot, worktrees: new Set(), baseStates: new Map() });
    const result = joinRemoteClaims(locals, read(document), holder);
    expect(result.ok && result.value.remote).toEqual([{ ...document, status: "remote" }]);
  }
});

test("parked continuation references do not alias the original remote owner", () => {
  const parked = runtimeSession(claimant, { continuation: { ...claimant, id: "continuation" } });
  const locals = heldClaimsFromSnapshot([local.document], {
    snapshot: { sessions: [parked], coverage: [] }, worktrees: new Set(), baseStates: new Map(),
  });
  expect(locals[0]?.status).toBe("live");
  const result = joinRemoteClaims(locals, read(remote(parked.continuation)), holder);
  expect(result.ok && result.value.local).toEqual([]);
  expect(result.ok && result.value.remote[0]?.document.claim.ref.id).toBe("continuation");
});
