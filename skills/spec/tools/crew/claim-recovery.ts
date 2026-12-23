import { readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { deleteClaim, fetchClaims, readHolder, remoteClaimOf } from "../claims/remote";
import { sameHolder, type Holder } from "../claims/holder";
import { claimFile, claimFromRecord, type Claim } from "../claims/store";
import { stateDirIn, type Git } from "../core/git";
import { parseJson } from "../core/json";

type ClaimRelease = { kind: "released" | "none" } | { kind: "refused"; reason: string };

// The claim of an ended session without a reservation. Its file and its copy on origin must both still name it.
export function releaseExactClaim(git: Git, repository: string, claim: Claim, host: string, current: () => boolean): ClaimRelease {
  const file = claimFile(stateDirIn(repository, "claims"), claim.spec, claim.phase);
  const bytes = readIfPresent(file);
  const now = bytes && claimFromRecord(parseJson(bytes));
  if (!bytes || !now || !sameClaim(now, claim)) return { kind: "none" };
  return releaseBytes(git, file, bytes, claim, readHolder(git, host), current);
}

function releaseBytes(git: Git, file: string, bytes: string, claim: Claim, holder: Holder, current: () => boolean): ClaimRelease {
  const refused = (reason: string) => ({ kind: "refused", reason } as const);
  if (git.out(["remote", "get-url", "origin"]).ok) {
    const remote = fetchClaims(git);
    if (!remote.ok) return refused("origin did not say who holds its claim (" + remote.reason + ")");
    const published = remoteClaimOf(remote.value, claim.spec, claim.phase);
    if (published && sameHolder(published.holder, holder) && sameClaim(published.claim, claim)) {
      if (!current()) return refused("it changed while it was being closed");
      const deleted = deleteClaim(git, claim.spec, claim.phase, published.sha);
      if (deleted.kind !== "pushed") return refused("origin did not confirm that its claim was released");
    }
  }
  if (!current() || !removeIfUnchanged(file, bytes)) return refused("its claim changed while it was being closed");
  return { kind: "released" };
}

function sameClaim(a: Claim, b: Claim): boolean {
  return a.sessionId === b.sessionId && a.workspace === b.workspace && a.claimedAt === b.claimedAt;
}
