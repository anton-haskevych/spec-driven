import { newestEvent } from "../hub/events";
import type { Hub } from "../hub/open";
import type { ClaimRow } from "./claim-row";
import { storeReleased } from "./claim-store";
import { remoteClaimOf, type RemotePort } from "./remote";

export type Release = { kind: "gone" } | { kind: "stays"; reason: string };

// Deletes the claim's ref by its exact commit. Deleting that commit twice does no harm, and a ref that moved on belongs to
// somebody else.
export function releaseOnRemote(origin: Pick<RemotePort, "remove" | "fetch">, { spec, phase, sha }: Pick<ClaimRow, "spec" | "phase" | "sha">): Release {
  if (sha === undefined || origin.remove(spec, phase, sha).kind === "pushed") return { kind: "gone" };
  // Refused, or the answer got lost. What origin has now says which.
  const claims = origin.fetch();
  if (!claims.ok) return { kind: "stays", reason: `origin didn't confirm that the claim is gone: ${claims.reason}` };
  return remoteClaimOf(claims.value, spec, phase)?.sha === sha ? { kind: "stays", reason: "origin still has the claim" } : { kind: "gone" };
}

// Origin first, then the hub. When a process dies in between, the next round sees that the claim is gone.
export function releaseClaim(hub: Hub, origin: Pick<RemotePort, "remove" | "fetch"> | undefined, claim: ClaimRow): Release {
  if (claim.unsent) return { kind: "stays", reason: "origin doesn't have it yet" };
  const newest = newestEvent(hub);
  if (!newest.ok) return { kind: "stays", reason: newest.reason };
  const released = origin ? releaseOnRemote(origin, claim) : { kind: "gone" } as const;
  if (released.kind !== "gone") return released;
  const stored = storeReleased(hub, claim, newest.value);
  return stored.ok ? released : { kind: "stays", reason: stored.reason };
}
