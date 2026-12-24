import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import type { Claim } from "../claims/claim";
import { claimDocumentsHere } from "../claims/on-this-computer";
import { joinRemoteClaims } from "../claims/remote-joins";
import { remoteHolderName, sameHolder, type Holder } from "../claims/holder";
import { heldClaimsFromSnapshot } from "../claims/snapshot-status";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { crewId, sameSession } from "../runtime/identity";
import type { Liveness } from "../runtime/liveness";
import type { SessionRef } from "../runtime/sessions";
import { sessionLabel } from "../sessions/label";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";

// Asks the apps about the sessions behind these claims. Whoever it leaves out is judged by Claude's own list.
export type JudgeClaims = (claims: readonly Pick<Claim, "spec" | "phase" | "sessionId" | "workspace">[]) => Promise<ReadonlyMap<string, Liveness>>;

export async function statusClaims(
  git: Git, spec: string, inputs: RuntimeBoardInputs, actor: { own?: SessionRef; holder: Holder }, origin: string, judge: JudgeClaims,
): Promise<Result<string[]>> {
  const { documents, remoteDocuments, baseStates, worktrees, snapshot } = inputs;
  const judged = await judge(documents.flatMap(({ claim }) => claim.spec === spec ? [{ spec, phase: claim.phase, sessionId: crewId(claim.ref), workspace: claim.workspace }] : []));
  const now = claimDocumentsHere(git, CLAUDE_CODE_SOURCE);
  if (!now.ok || !remoteDocuments || !isDeepStrictEqual(now.value, documents))
    return { ok: false, reason: "claim evidence changed or unavailable, refresh status" };
  const local = heldClaimsFromSnapshot(documents, { snapshot, judged, baseStates, worktrees: new Set(worktrees.map((tree) => tree.path)) });
  const held = joinRemoteClaims(local, { ok: true, value: remoteDocuments }, actor.holder);
  if (!held.ok) return held;

  const lines: string[] = [];
  const recovery = new Set<string>();
  for (const row of [...held.value.remote, ...held.value.local]) {
    const { claim } = row.document;
    if (claim.spec !== spec) continue;
    if (row.status === "remote" && sameHolder(row.holder, actor.holder) && actor.own && sameSession(claim.ref, actor.own))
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
