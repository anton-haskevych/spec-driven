import type { Action, Answer } from "../core/run-action";
import { sameHolder } from "./holder";
import type { ClaimRow } from "./release-rules";
import { remoteClaimOf } from "./remote";
import type { RemotePort } from "./remote-take";

// Deletes the claim's ref by its exact commit, then the row. Deleting that commit twice does no harm, and a ref that
// moved on belongs to somebody else.
export function releaseClaim(origin: Pick<RemotePort, "remove" | "fetch">): Action<ClaimRow> {
  return (claim) => claim.releasing ? async () => release(origin, claim) : undefined;
}

const GONE = { kind: "next", row: undefined } as const;

function release(origin: Pick<RemotePort, "remove" | "fetch">, claim: ClaimRow): Answer<ClaimRow> {
  const { spec, phase, session, person, machine, remoteSha } = claim;
  if (remoteSha && origin.remove(spec, phase, remoteSha).kind === "pushed") return GONE;
  // Refused, or the answer got lost. What origin has now says which.
  const claims = origin.fetch();
  if (!claims.ok) return { kind: "wait", reason: "origin didn't confirm that the claim is gone: " + claims.reason };
  const there = remoteClaimOf(claims.value, spec, phase);
  const own = there?.claim.sessionId === session && sameHolder(there.holder, { user: person, host: machine }) ? there : undefined;
  if (!own || (remoteSha && own.sha !== remoteSha)) return GONE;
  return remoteSha ? { kind: "wait", reason: "origin still has the claim" } : { kind: "next", row: { ...claim, remoteSha: own.sha } };
}
