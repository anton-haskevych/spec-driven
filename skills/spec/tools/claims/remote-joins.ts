import type { Result } from "../core/result";
import { sameSession } from "../runtime/identity";
import { matchingMirror } from "./managed-owner";
import type { RemoteClaimDocument } from "./remote-documents";
import { sameHolder, type Holder } from "./remote-payload";
import type { SnapshotHeldClaim } from "./snapshot-status";

export interface RemoteHeldClaimDocument extends RemoteClaimDocument {
  status: "remote";
}

export interface RemoteClaimJoin {
  local: readonly SnapshotHeldClaim[];
  remote: readonly RemoteHeldClaimDocument[];
}

function mirror(held: SnapshotHeldClaim, remote: RemoteClaimDocument, holder: Holder): boolean {
  const local = held.document;
  if (local.record.claimGeneration !== undefined || remote.document.record.claimGeneration !== undefined
    || local.record.originClaimSha !== undefined || local.record.originKey !== undefined) {
    return matchingMirror(local, remote, holder);
  }
  return sameHolder(remote.holder, holder) && sameSession(local.claim.ref, remote.document.claim.ref);
}

export function joinRemoteClaims(local: readonly SnapshotHeldClaim[], fetched: Result<readonly RemoteClaimDocument[]>, holder: Holder): Result<RemoteClaimJoin> {
  if (!fetched.ok) return fetched;
  const displaced = new Set<SnapshotHeldClaim>();
  const remote: RemoteHeldClaimDocument[] = [];
  for (const remoteClaim of fetched.value) {
    const claim = remoteClaim.document.claim;
    const held = local.find(({ document: own }) => own.claim.spec === claim.spec && own.claim.phase === claim.phase);
    if (held && mirror(held, remoteClaim, holder)) continue;
    if (held) displaced.add(held);
    remote.push({ ...remoteClaim, status: "remote" });
  }
  return { ok: true, value: { local: local.filter((held) => !displaced.has(held)), remote } };
}
