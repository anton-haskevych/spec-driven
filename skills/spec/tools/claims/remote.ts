import { authorName, type Git } from "../core/git";
import { UNKNOWN } from "../core/people";
import type { Result } from "../core/result";
import { leasePush, NETWORK } from "../core/remote-push";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { claimFromRecord } from "./claim";
import type { ReadClaim } from "./claim-store";
import type { Holder } from "./holder";
import { originClaimListing } from "./origin-claims";
import { decodeOriginClaimListing, type RemoteClaimListing } from "./remote-read";
import { CLAIM_REFS, claimRef, encodeRemotePayload, type PushOutcome, type RemoteClaim, type RemotePayload } from "./remote-payload";

// The claims as origin has them, one ref each.

export type Lease = { kind: "absent" } | { kind: "at"; sha: string };
export type ClaimRead = Result<RemoteClaim[]> & { invalid?: true };

export interface RemotePort {
  // Its commit, before anybody pushes it.
  prepare(payload: RemotePayload): Result<ReadClaim>;
  push(claim: ReadClaim, lease: Lease): PushOutcome;
  remove(spec: string, phase: string, sha: string): PushOutcome;
  fetch(): ClaimRead;
  // undefined: origin didn't answer.
  hasBranch(branch: string): boolean | undefined;
}

// Undefined: this repository has no origin.
export function gitRemotePort(git: Git): RemotePort | undefined {
  if (!git.out(["remote", "get-url", "origin"]).ok) return undefined;
  return {
    prepare(payload) {
      const body = encodeRemotePayload(payload.claim, payload.holder);
      const commit = payloadCommit(git, body);
      return commit.ok ? { ok: true, value: { ...payload, sha: commit.value, body } } : commit;
    },
    push({ claim, sha }, lease) {
      const ref = claimRef(claim.spec, claim.phase);
      return leasePush(git, ref, lease.kind === "absent" ? "" : lease.sha, `${sha}:${ref}`);
    },
    remove(spec, phase, sha) {
      const ref = claimRef(spec, phase);
      return leasePush(git, ref, sha, `:${ref}`);
    },
    fetch: () => fetchClaims(git),
    hasBranch: (branch) => branchOnOrigin(git, branch),
  };
}

export function readHolder(git: Git, host: string): Holder {
  return { user: authorName(git) ?? UNKNOWN, host };
}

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

const LS_REMOTE_NO_MATCH = 2;

function branchOnOrigin(git: Git, branch: string): boolean | undefined {
  const listed = git.run(["ls-remote", "--exit-code", "--heads", "origin", branch], NETWORK);
  if (listed.code === 0) return true;
  return listed.code === LS_REMOTE_NO_MATCH ? false : undefined;
}

export function remoteClaimOf(claims: readonly RemoteClaim[], spec: string, phase: string): RemoteClaim | undefined {
  return claims.find((remote) => remote.claim.spec === spec && remote.claim.phase === phase);
}

function payloadCommit(git: Git, message: string): Result<string> {
  const emptyTree = git.out(["mktree"], { stdin: "" });
  return emptyTree.ok ? git.out(["commit-tree", emptyTree.value, "-m", message]) : emptyTree;
}
