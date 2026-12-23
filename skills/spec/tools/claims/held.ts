import { callerContext } from "../runtime/caller-context";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { SpecState } from "../core/spec-state";
import type { LiveSession } from "../sessions/live";
import { loadWorkspaces, type Workspace } from "../workspaces/list";
import { hostname } from "node:os";
import { legacyClaudeRef } from "../sessions/own";
import { sameSession } from "../runtime/identity";
import { fetchClaims, readHolder, type ClaimRead } from "./remote";
import { claimStatus, type ClaimContext, type HeldClaim } from "./rules";
import { claimsDir, loadClaims, type Claim } from "./store";

// An unreadable worktree list counts every claimed worktree as present: no claim reads gone by accident.
function claimContext(worktrees: Result<Workspace[]>, sessions: Result<LiveSession[]>, baseStates: ReadonlyMap<string, SpecState>, claims: readonly Claim[]): ClaimContext {
  const paths = worktrees.ok ? worktrees.value.map((worktree) => worktree.path) : claims.map((claim) => claim.workspace);
  return { sessions, unlistedMayRun: !!callerContext(), worktrees: new Set(paths), baseStates };
}

export function heldClaims(git: Git, sessions: Result<LiveSession[]>, baseStates: ReadonlyMap<string, SpecState>, worktrees?: Result<Workspace[]>, evidence?: ClaimContext["evidence"]): HeldClaim[] {
  const dir = claimsDir(git);
  if (!dir.ok) return [];
  const { claims } = loadClaims(dir.value);
  if (claims.length === 0) return [];
  const context = { ...claimContext(worktrees ?? loadWorkspaces(git), sessions, baseStates, claims), ...(evidence && { evidence }) };
  return claims.map((claim) => ({ claim, status: claimStatus(claim, context) }));
}

// `unchecked` says why origin could not be asked. The list is then empty, which is not the same as "nobody".
export type RemoteHeld = Result<HeldClaim[]> & { unchecked?: string };

// A mirrored claim must match the target and holder as well as the legacy Claude identity.
export function remoteHeldClaims(git: Git, local: readonly Pick<HeldClaim, "claim">[]): RemoteHeld {
  return git.out(["remote", "get-url", "origin"]).ok ? heldElsewhere(git, local, fetchClaims(git)) : { ok: true, value: [] };
}

export function heldElsewhere(git: Git, local: readonly Pick<HeldClaim, "claim">[], fetched: ClaimRead): RemoteHeld {
  if (!fetched.ok) return fetched.invalid
    ? { ok: false, reason: `cannot verify origin claims: ${fetched.reason}` }
    : { ok: true, value: [], unchecked: fetched.reason };
  const here = readHolder(git, hostname());
  const value = fetched.value.flatMap<HeldClaim>(({ claim, holder }) => {
    const mirrored = here.host === holder.host && here.user === holder.user && local.some(({ claim: own }) =>
      own.spec === claim.spec && own.phase === claim.phase && sameSession(legacyClaudeRef(own.sessionId), legacyClaudeRef(claim.sessionId)));
    return mirrored ? [] : [{ claim, status: "remote" as const, holder }];
  });
  return { ok: true, value };
}

// Origin is the arbiter: a ref naming another session for a phase this machine still has a file for
// means that phase was taken over here, so the stale file stops counting until release removes it.
export function withoutTakenOver(local: readonly HeldClaim[], remote: readonly HeldClaim[]): HeldClaim[] {
  const taken = new Set(remote.map(({ claim }) => `${claim.spec}#${claim.phase}`));
  return local.filter(({ claim }) => !taken.has(`${claim.spec}#${claim.phase}`));
}
