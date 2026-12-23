import { existsSync } from "node:fs";
import { isHere, knownClaims } from "../../claims/on-this-computer";
import { originClaimListing } from "../../claims/origin-claims";
import { decodeOriginClaimListing, type RemoteClaimListing } from "../../claims/remote-read";
import { claimOfRow, holderOfRow, type ClaimRow } from "../../claims/claim-row";
import { legacyClaudeRef } from "../../sessions/own";
import { CLAIM_REFS } from "../../claims/remote-payload";
import { gitCommonDir, type Git } from "../../core/git";
import type { Result } from "../../core/result";
import { workersOf } from "../../crew/read-workers";
import { occupies } from "../../crew/rules/crews";
import type { ReadFrom } from "../../record/read";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sessionKey } from "../../runtime/identity";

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
  if (existsSync(common.value)) {
    const workers = workersOf(common.value);
    if (!workers.ok) warnings.push("Workers unavailable: " + workers.reason);
    else for (const worker of workers.value) if (occupies(worker) && worker.kind === "execute")
      rows.push({ spec: worker.spec, phase: worker.target, holder: worker.title + " (" + worker.state + ")", version: worker.id });
  }
  const listing = from === "hub" ? undefined : askOrigin(git);
  if (!listing) {
    const known = knownClaims(git);
    if (known.ok) rows.push(...known.value.map(assignmentOf));
    else warnings.push("Assignments unavailable: " + known.reason);
  } else {
    const remote = listing.ok ? decodeOriginClaimListing(listing.value, () => CLAUDE_CODE_SOURCE) : listing;
    if (!remote.ok) warnings.push("Remote assignments unavailable: " + remote.reason);
    else for (const { document: { claim }, holder, sha } of remote.value) {
      rows.push({ spec: claim.spec, phase: claim.phase, holder: sessionKey(claim.ref) + " at " + holder.user + "@" + holder.host, version: sha });
    }
    // One of this computer that origin doesn't show counts until a round says that it is gone.
    const known = knownClaims(git), seen = new Set(rows.map(({ version }) => version));
    if (!known.ok) warnings.push("Assignments unavailable: " + known.reason);
    else rows.push(...known.value.filter((claim) => isHere(claim) && !seen.has(claim.sha ?? "")).map(assignmentOf));
  }
  return { rows, warnings };
}

function assignmentOf(row: ClaimRow): Assignment {
  const { user, host } = holderOfRow(row);
  return { spec: row.spec, phase: row.phase, holder: sessionKey(legacyClaudeRef(row.session)) + " at " + user + "@" + host, version: row.sha ?? JSON.stringify(claimOfRow(row)) };
}

// Undefined: there is no origin to ask.
function askOrigin(git: Git): Result<RemoteClaimListing> | undefined {
  const remotes = git.out(["remote"]);
  if (!remotes.ok) return remotes;
  return remotes.value.split("\n").includes("origin") ? originClaimListing(git, { remote: "origin", refs: CLAIM_REFS }) : undefined;
}
