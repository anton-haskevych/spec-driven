import { sameHost } from "../sessions/same-host";
import { publishedRevision } from "./published-revision";
import type { RemoteClaim, RemotePayload } from "./remote-payload";

// Whose claim it is, whatever commit it has on origin.
export interface ClaimIdentity { session: string; machine: string; takenAt: string }

export const identityOf = ({ claim, holder }: RemotePayload): ClaimIdentity => ({ session: claim.sessionId, machine: holder.host, takenAt: claim.claimedAt });

const isSameSession = (one: ClaimIdentity, other: ClaimIdentity) => one.session === other.session && sameHost(one.machine, other.machine);
export const isSameClaim = (one: ClaimIdentity, other: ClaimIdentity) => isSameSession(one, other) && one.takenAt === other.takenAt;

// What origin has for the phase of a claim that was taken here. "theirs": they were first.
export type Standing = "free" | "mine" | "replaceable" | "theirs";

// An earlier claim of the same session is replaced and not adopted: a delete of it can still be under way.
export function standingOf(there: RemoteClaim | undefined, ours: ClaimIdentity, replaces: readonly ClaimIdentity[]): Standing {
  if (!there) return "free";
  const found = identityOf(there);
  if (isSameClaim(found, ours)) return "mine";
  const mayGo = isSameSession(found, ours) || replaces.some((each) => isSameClaim(each, found)) || publishedRevision(there.claim.sessionId, there.claim.workspace, there.holder);
  return mayGo ? "replaceable" : "theirs";
}

// Longer than any push of ours can be under way.
export const LATE_MS = 2 * 60_000;

// A push without an answer can still arrive. Sent again before that, it would come back after the claim was given back.
export const canStillArrive = (pushedAt: number | undefined, now: number): boolean => pushedAt !== undefined && now - pushedAt <= LATE_MS;
