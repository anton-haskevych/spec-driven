import { hostname } from "node:os";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { inHub } from "../hub/open";
import type { ClaudeSource } from "../runtime/sessions";
import { sameHost } from "../sessions/session-doc";
import { cloneHere } from "../workspaces/clone-hub";
import type { Claim } from "./claim";
import { claimOfRow, holderOfRow, type ClaimRow } from "./claim-row";
import { claimsOf } from "./claim-store";
import { decodeClaimRecord, type ClaimDocument } from "./document";
import type { RemoteClaimDocument, RemoteLegacySource } from "./remote-documents";

// How commands read claims. What the remote has is in the hub since the last round, and what was taken here at once.

export function knownClaims(git: Git): Result<ClaimRow[]> {
  const here = cloneHere(git);
  return here.ok ? inHub((hub) => claimsOf(hub, here.value.project)) : here;
}

// Those that origin will only hear of. A release reads the claims there, and these as well.
export function claimsOnTheirWay(git: Git, spec: string): Result<ClaimRow[]> {
  const claims = knownClaims(git);
  return claims.ok ? { ok: true, value: claims.value.filter((claim) => claim.unsent && claim.spec === spec) } : claims;
}

export const isHere = ({ machine }: Pick<ClaimRow, "machine">, host = hostname()): boolean => sameHost(machine, host);

// Those whose sessions this computer can judge.
export function claimsHere(git: Git, host?: string): Result<Claim[]> {
  const claims = knownClaims(git);
  return claims.ok ? { ok: true, value: claims.value.filter((claim) => isHere(claim, host)).map(claimOfRow) } : claims;
}

// The same with the app each session runs in.
export function claimDocumentsHere(git: Git, source?: ClaudeSource): Result<ClaimDocument[]> {
  const claims = claimsHere(git);
  if (!claims.ok) return claims;
  const documents = claims.value.map((claim) => decodeClaimRecord(claim, source));
  const unreadable = documents.find((document) => !document.ok);
  return unreadable && !unreadable.ok ? unreadable : { ok: true, value: documents.flatMap((document) => document.ok ? [document.value] : []) };
}

// What the board shows of other computers. This one's are in it too, as origin would list them.
export function remoteDocuments(claims: Result<readonly ClaimRow[]>, legacySource: RemoteLegacySource): Result<readonly RemoteClaimDocument[]> {
  if (!claims.ok) return claims;
  const documents: RemoteClaimDocument[] = [];
  for (const row of claims.value) {
    const holder = holderOfRow(row), document = decodeClaimRecord(claimOfRow(row), legacySource(holder));
    if (!document.ok) return document;
    documents.push({ document: document.value, holder, sha: row.sha ?? "" });
  }
  return { ok: true, value: documents };
}
