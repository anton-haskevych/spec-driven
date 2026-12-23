import { authorName, type Git } from "../core/git";
import { UNKNOWN } from "../core/people";
import type { Result } from "../core/result";
import { leasePush, NETWORK, type PushOutcome } from "../core/remote-push";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { beforeClaimPush } from "./confirm-claim";
import { originClaimListing } from "./origin-claims";
import { decodeOriginClaimListing, type RemoteClaimListing } from "./remote-read";
import { claimFromRecord } from "./store";
import { CLAIM_REFS, claimRef, encodeRemotePayload, type RemotePayload } from "./remote-payload";
import type { Holder } from "./holder";

export interface RemoteClaim extends RemotePayload {
  sha: string;
}

export type Lease = { kind: "absent" } | { kind: "at"; sha: string };

export type PushedClaim = { kind: "pushed"; sha: string } | Exclude<PushOutcome, { kind: "pushed" }>;

const LS_REMOTE_NO_MATCH = 2;

export function readHolder(git: Git, host: string): Holder {
  return { user: authorName(git) ?? UNKNOWN, host };
}

export function pushClaim(git: Git, payload: RemotePayload, lease: Lease): PushedClaim {
  const body = encodeRemotePayload(payload.claim, payload.holder);
  const commit = payloadCommit(git, body);
  if (!commit.ok) return { kind: "offline", reason: commit.reason };
  const ref = claimRef(payload.claim.spec, payload.claim.phase);
  const hub = beforeClaimPush(git);
  const outcome = leasePush(git, ref, lease.kind === "absent" ? "" : lease.sha, `${commit.value}:${ref}`);
  if (outcome.kind !== "pushed") return outcome;
  hub.taken({ ...payload, sha: commit.value, body });
  return { kind: "pushed", sha: commit.value };
}

export function deleteClaim(git: Git, spec: string, phase: string, ownSha: string, destination?: string): PushOutcome {
  const ref = claimRef(spec, phase);
  const hub = beforeClaimPush(git);
  const outcome = leasePush(git, ref, ownSha, `:${ref}`, destination);
  if (outcome.kind === "pushed") hub.released({ spec, phase }, ownSha);
  return outcome;
}

export type ClaimRead = Result<RemoteClaim[]> & { invalid?: true };

export function fetchClaims(git: Git): ClaimRead {
  const listing = originClaimListing(git, { remote: "origin", refs: CLAIM_REFS });
  if (!listing.ok) return listing.offline ? { ok: false, reason: listing.reason } : { ...listing, invalid: true };
  return remoteClaims(listing.value);
}

export function remoteClaims(listing: RemoteClaimListing): ClaimRead {
  const decoded = decodeOriginClaimListing(listing, () => CLAUDE_CODE_SOURCE);
  if (!decoded.ok) return { ...decoded, invalid: true };
  const claims: RemoteClaim[] = [];
  for (const { document, holder, sha } of decoded.value) {
    const claim = claimFromRecord(document.record);
    if (!claim) return { ok: false, reason: "origin claim requires a compatible writer", invalid: true };
    claims.push({ claim, holder, sha });
  }
  return { ok: true, value: claims };
}

export function branchOnOrigin(git: Git, branch: string): boolean | undefined {
  const listed = git.run(["ls-remote", "--exit-code", "--heads", "origin", branch], NETWORK);
  if (listed.code === 0) return true;
  return listed.code === LS_REMOTE_NO_MATCH ? false : undefined;
}

export function remoteClaimOf(claims: readonly RemoteClaim[], spec: string, phase: string): RemoteClaim | undefined {
  return claims.find((remote) => remote.claim.spec === spec && remote.claim.phase === phase);
}

export function payloadCommit(git: Git, message: string): Result<string> {
  const emptyTree = git.out(["mktree"], { stdin: "" });
  return emptyTree.ok ? git.out(["commit-tree", emptyTree.value, "-m", message]) : emptyTree;
}
