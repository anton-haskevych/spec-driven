import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { readClaimDocuments } from "../claims/read-documents";
import { joinRemoteClaims } from "../claims/remote-joins";
import { remoteHolderName, sameHolder, type Holder } from "../claims/remote-payload";
import { heldClaimsFromSnapshot } from "../claims/snapshot-status";
import { claimsDir } from "../claims/store";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { sameSession, sameSource } from "../runtime/identity";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import { sessionLabel } from "../sessions/label";

export function observedHere({ sessions, coverage }: SessionSnapshot, own: SessionRef, cwd: string): boolean {
  const matching = sessions.filter((session) => sameSession(session.ref, own));
  const source = coverage.filter((row) => sameSource(row.source, own.source));
  return matching.length === 1 && matching[0]?.cwd === cwd && source.length === 1 && source[0]?.state === "complete"
    && coverage.every((row) => row.state !== "unavailable")
    && ["claude", "codex"].every((runtime) => coverage.some((row) => row.source.runtime === runtime));
}

export function statusClaims(
  git: Git, spec: string, inputs: RuntimeBoardInputs, snapshot: SessionSnapshot,
  actor: { own: SessionRef; holder: Holder }, origin: string,
): Result<string[]> {
  const { documents, remoteDocuments, baseStates, worktrees } = inputs;
  const dir = claimsDir(git);
  if (!dir.ok) return dir;
  const claude = snapshot.coverage.filter(({ source }) => source.runtime === "claude");
  const key = claude.length === 1 && claude[0]?.source.key;
  const current = readClaimDocuments(dir.value, key ? { runtime: "claude", key } : undefined);
  if (!current.ok || !remoteDocuments || !isDeepStrictEqual(current.value, documents))
    return { ok: false, reason: "claim evidence changed or unavailable, refresh status" };
  const local = heldClaimsFromSnapshot(documents, {
    snapshot, baseStates, worktrees: new Set(worktrees.map((tree) => tree.path)),
  });
  const held = joinRemoteClaims(local, { ok: true, value: remoteDocuments }, actor.holder);
  if (!held.ok) return held;

  const lines: string[] = [];
  const recovery = new Set<string>();
  for (const row of [...held.value.remote, ...held.value.local]) {
    const { claim } = row.document;
    if (claim.spec !== spec) continue;
    if (row.status === "remote" && sameHolder(row.holder, actor.holder) && sameSession(claim.ref, actor.own))
      recovery.add(claim.phase);
    const name = row.status === "remote" ? remoteHolderName({ holder: row.holder, claim })
      : sessionLabel(claim.sessionName, claim.ref.id);
    lines.push("Claim: " + spec + "#" + claim.phase + " · " + row.status + " · " + name + " (" + claim.ref.source.runtime + ")");
  }
  for (const row of local) {
    const { claim, record } = row.document;
    if (claim.spec !== spec) continue;
    const mirrored = remoteDocuments.some(({ document }) => document.claim.spec === spec && document.claim.phase === claim.phase);
    if (!held.value.local.includes(row) || !mirrored || row.status !== "live"
      || (record.originKey !== undefined && record.originKey !== origin)) {
      recovery.add(claim.phase);
    }
  }
  for (const phase of recovery)
    lines.push("Preserve local work on " + spec + "#" + phase + " and reconcile ownership before continuing.");
  return { ok: true, value: lines };
}
