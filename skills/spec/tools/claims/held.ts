import { callerContext } from "../runtime/caller-context";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { SpecState } from "../core/spec-state";
import type { LiveSession } from "../sessions/live";
import { loadWorkspaces, type Workspace } from "../workspaces/list";
import type { Claim } from "./claim";
import { claimOfRow, holderOfRow, type ClaimRow } from "./claim-row";
import { claimsHere, isHere } from "./on-this-computer";
import { fetchClaims, type ClaimRead } from "./remote";
import { claimStatus, type ClaimContext, type HeldClaim } from "./rules";

// An unreadable worktree list counts every claimed worktree as present: no claim reads gone by accident.
function claimContext(worktrees: Result<Workspace[]>, sessions: Result<LiveSession[]>, baseStates: ReadonlyMap<string, SpecState>, claims: readonly Claim[]): ClaimContext {
  const paths = worktrees.ok ? worktrees.value.map((worktree) => worktree.path) : claims.map((claim) => claim.workspace);
  return { sessions, unlistedMayRun: !!callerContext(), worktrees: new Set(paths), baseStates };
}

export function heldClaims(git: Git, sessions: Result<LiveSession[]>, baseStates: ReadonlyMap<string, SpecState>, worktrees?: Result<Workspace[]>, evidence?: ClaimContext["evidence"]): HeldClaim[] {
  const here = claimsHere(git);
  if (!here.ok || !here.value.length) return [];
  const claims = here.value;
  const context = { ...claimContext(worktrees ?? loadWorkspaces(git), sessions, baseStates, claims), ...(evidence && { evidence }) };
  return claims.map((claim) => ({ claim, status: claimStatus(claim, context) }));
}

// `unchecked` says why origin could not be asked. The list is then empty, which is not the same as "nobody".
export type RemoteHeld = Result<HeldClaim[]> & { unchecked?: string };

export function remoteHeldClaims(git: Git): RemoteHeld {
  return git.out(["remote", "get-url", "origin"]).ok ? heldElsewhere(fetchClaims(git)) : { ok: true, value: [] };
}

// The same from what the hub has.
export const knownElsewhere = (claims: readonly ClaimRow[]): HeldClaim[] =>
  claims.filter((claim) => !isHere(claim)).map((claim) => ({ claim: claimOfRow(claim), status: "remote", holder: holderOfRow(claim) }));

// Those of other computers. This one's are judged by their sessions.
export function heldElsewhere(fetched: ClaimRead): RemoteHeld {
  if (!fetched.ok) return fetched.invalid
    ? { ok: false, reason: `cannot verify origin claims: ${fetched.reason}` }
    : { ok: true, value: [], unchecked: fetched.reason };
  return { ok: true, value: fetched.value.filter(({ holder }) => !isHere({ machine: holder.host })).map(({ claim, holder }) => ({ claim, status: "remote", holder })) };
}
