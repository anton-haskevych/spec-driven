import { existsSync } from "node:fs";
import { readClaimDocuments } from "../../claims/read-documents";
import { originClaimListing } from "../../claims/origin-claims";
import { decodeOriginClaimListing, type RemoteClaimListing } from "../../claims/remote-read";
import { CLAIM_REFS } from "../../claims/remote-payload";
import { gitCommonDir, stateDirIn, type Git } from "../../core/git";
import type { Result } from "../../core/result";
import { workersOf } from "../../crew/read-workers";
import { occupies } from "../../crew/rules/crews";
import type { ReadFrom } from "../../record/read";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sessionKey } from "../../runtime/identity";
import { sharedClaims } from "../../sync/shared";

export interface Assignment {
  spec: string;
  phase: string;
  holder: string;
  version: string;
}

// `hub` for showing them. A change to the plan is decided by what origin says now, or it could pass a claim that is
// seconds old.
export function readAssignments(git: Git, from: Exclude<ReadFrom, "clone">) {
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
    const workers = workersOf(common.value);
    if (!workers.ok) warnings.push("Workers unavailable: " + workers.reason);
    else for (const worker of workers.value) if (occupies(worker) && worker.kind === "execute")
      rows.push({ spec: worker.spec, phase: worker.target, holder: worker.title + " (" + worker.state + ")", version: worker.id });
  }
  const kept = from === "hub" ? sharedClaims(git) : undefined;
  const listing = kept?.ok ? kept : askOrigin(git);
  if (listing) {
    const remote = listing.ok ? decodeOriginClaimListing(listing.value, () => CLAUDE_CODE_SOURCE) : listing;
    if (!remote.ok) warnings.push("Remote assignments unavailable: " + remote.reason);
    else for (const { document: { claim }, holder, sha } of remote.value) {
      rows.push({ spec: claim.spec, phase: claim.phase, holder: sessionKey(claim.ref) + " at " + holder.user + "@" + holder.host, version: sha });
    }
  }
  return { rows, warnings };
}

// Undefined: there is no origin to ask.
function askOrigin(git: Git): Result<RemoteClaimListing> | undefined {
  const remotes = git.out(["remote"]);
  if (!remotes.ok) return remotes;
  return remotes.value.split("\n").includes("origin") ? originClaimListing(git, { remote: "origin", refs: CLAIM_REFS }) : undefined;
}
