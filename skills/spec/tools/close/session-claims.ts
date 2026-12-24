import { releasedBy } from "../claims/claim-store";
import { isHere, knownClaims } from "../claims/on-this-computer";
import type { ClaimRow } from "../claims/claim-row";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { inHub } from "../hub/open";
import { cloneHere } from "../workspaces/clone-hub";
import type { SessionClaims } from "./plan-facts";

const ownIn = (claims: readonly ClaimRow[], session: string) => claims.filter((claim) => isHere(claim) && claim.session === session);

// Nobody knows who asks: then nothing is anybody's.
export function readSessionClaims(git: Git, session: string | undefined): Result<SessionClaims> {
  if (session === undefined) return { ok: true, value: { held: [], released: [] } };
  const here = cloneHere(git), claims = here.ok ? knownClaims(git) : here;
  if (!here.ok || !claims.ok) return { ok: false, reason: here.ok && !claims.ok ? claims.reason : "this clone can't be read" };
  const released = inHub((hub) => releasedBy(hub, here.value.project, session));
  return released.ok ? { ok: true, value: { held: ownIn(claims.value, session).map(({ spec, phase }) => ({ spec, phase })), released: released.value } } : released;
}
