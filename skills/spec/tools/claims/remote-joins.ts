import type { Result } from "../core/result";
import { sameSession } from "../runtime/identity";
import type { RemoteClaimDocument } from "./remote-documents";
import type { Holder } from "./remote-payload";
import type { SnapshotHeldClaim } from "./snapshot-status";

export interface RemoteHeldClaimDocument extends RemoteClaimDocument {
  status: "remote";
}

export interface RemoteClaimJoin {
  local: readonly SnapshotHeldClaim[];
  remote: readonly RemoteHeldClaimDocument[];
}

export function joinRemoteClaims(local: readonly SnapshotHeldClaim[], fetched: Result<readonly RemoteClaimDocument[]>, holder: Holder): Result<RemoteClaimJoin> {
  if (!fetched.ok) return fetched;
  const displaced = new Set<SnapshotHeldClaim>();
  const remote: RemoteHeldClaimDocument[] = [];
  for (const remoteClaim of fetched.value) {
    const claim = remoteClaim.document.claim;
    const held = local.find(({ document: own }) => own.claim.spec === claim.spec && own.claim.phase === claim.phase);
    const mirrored = held && remoteClaim.holder.host === holder.host && remoteClaim.holder.user === holder.user
      && sameSession(held.document.claim.ref, claim.ref);
    if (mirrored) continue;
    if (held) displaced.add(held);
    remote.push({ ...remoteClaim, status: "remote" });
  }
  return { ok: true, value: { local: local.filter((held) => !displaced.has(held)), remote } };
}
