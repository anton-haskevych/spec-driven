import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { mayMissSessions } from "../sessions/own";
import { loadWorkspaces, type Workspace } from "../workspaces/list";
import type { Claim } from "./claim";
import { claimOfRow, holderOfRow, type ClaimRow } from "./claim-row";
import { claimsHere, isHere } from "./on-this-computer";
import { claimStatus, type ClaimContext, type HeldClaim } from "./rules";

// An unreadable worktree list counts every claimed worktree as present: no claim reads gone by accident.
function claimContext(worktrees: Result<readonly Workspace[]>, claims: readonly Claim[]): Pick<ClaimContext, "worktrees"> {
  const paths = worktrees.ok ? worktrees.value.map((worktree) => worktree.path) : claims.map((claim) => claim.workspace);
  return { worktrees: new Set(paths) };
}

interface Asked extends Pick<ClaimContext, "sessions" | "baseStates" | "evidence"> {
  // The session that asks.
  own: string | undefined;
  worktrees?: Result<readonly Workspace[]>;
}

export function heldClaims(git: Git, { own, sessions, baseStates, worktrees, evidence }: Asked): HeldClaim[] {
  const here = claimsHere(git);
  if (!here.ok || !here.value.length) return [];
  const claims = here.value;
  const context = { sessions, baseStates, unlistedMayRun: mayMissSessions(own), ...claimContext(worktrees ?? loadWorkspaces(git), claims), ...(evidence && { evidence }) };
  return claims.map((claim) => ({ claim, status: claimStatus(claim, context) }));
}

// Those of other computers, from what the hub has. This one's are judged by their sessions.
export const knownElsewhere = (claims: readonly ClaimRow[]): HeldClaim[] =>
  claims.filter((claim) => !isHere(claim)).map((claim) => ({ claim: claimOfRow(claim), status: "remote", holder: holderOfRow(claim) }));
