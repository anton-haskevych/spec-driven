import { existsSync } from "node:fs";
import { readClaimDocuments } from "../../claims/read-documents";
import { originClaimListing } from "../../claims/origin-claims";
import { decodeOriginClaimListing } from "../../claims/remote-read";
import { CLAIM_REFS } from "../../claims/remote-payload";
import { gitCommonDir, stateDirIn, type Git } from "../../core/git";
import { readReservations } from "../../crew/machine-participants";
import { reservationOf } from "../../crew/reservations-document";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sessionKey } from "../../runtime/identity";

export interface Assignment {
  spec: string;
  phase: string;
  holder: string;
  version: string;
}

export function readAssignments(git: Git) {
  const rows: Assignment[] = [];
  const warnings: string[] = [];
  const common = gitCommonDir(git);
  if (!common.ok) return { rows, warnings: ["Assignments unavailable: " + common.reason] };
  const local = readClaimDocuments(stateDirIn(common.value, "claims"), CLAUDE_CODE_SOURCE);
  if (!local.ok) warnings.push(local.reason);
  else for (const { claim } of local.value) {
    rows.push({ spec: claim.spec, phase: claim.phase, holder: sessionKey(claim.ref), version: JSON.stringify(claim) });
  }
  if (existsSync(common.value)) {
    const workers = readReservations(common.value);
    if (!workers) warnings.push("Cannot verify crew reservations");
    for (const worker of workers ?? []) {
      const { target, user, launchKey } = reservationOf(worker);
      if (target.kind === "execute") rows.push({ spec: target.spec, phase: target.id, holder: user + " (" + worker.state + ")", version: launchKey });
    }
  }
  const remotes = git.out(["remote"]);
  if (!remotes.ok) warnings.push(remotes.reason);
  else if (remotes.value.split("\n").includes("origin")) {
    const listing = originClaimListing(git, { remote: "origin", refs: CLAIM_REFS });
    const remote = listing.ok ? decodeOriginClaimListing(listing.value, () => CLAUDE_CODE_SOURCE) : listing;
    if (!remote.ok) warnings.push("Remote assignments unavailable: " + remote.reason);
    else for (const { document: { claim }, holder, sha } of remote.value) {
      rows.push({ spec: claim.spec, phase: claim.phase, holder: sessionKey(claim.ref) + " at " + holder.user + "@" + holder.host, version: sha });
    }
  }
  return { rows, warnings };
}
