import { publishedRevision } from "../../claims/claim";
import type { Target } from "../../claims/revision-claim";
import { decodeClaimRecord } from "../../claims/document";
import type { SessionRef } from "../../runtime/sessions";
import { existsSync } from "node:fs";
import { isHere, knownClaims } from "../../claims/on-this-computer";
import { originClaimListing } from "../../claims/origin-claims";
import { decodeOriginClaimListing, type RemoteClaimListing } from "../../claims/remote-read";
import { claimOfRow, holderOfRow, type ClaimRow } from "../../claims/claim-row";
import { legacyClaudeRef, sessionRefOf } from "../../sessions/own";
import { CLAIM_REFS } from "../../claims/remote-payload";
import { gitCommonDir, type Git } from "../../core/git";
import type { Result } from "../../core/result";
import { workersOf } from "../../crew/read-workers";
import { hostKey, occupies, type Worker } from "../../crew/rules/crews";
import type { ReadFrom } from "../../record/read";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { APP_NAMES, appName, sessionKey } from "../../runtime/identity";

export interface Assignment {
  spec: string;
  phase: string;
  holder: string;
  version: string;
  display?: { kind: "worker" | "claim"; ref?: SessionRef; local: boolean; person?: string };
}

// `hub` for showing them. A change to the plan is decided by what origin says now, or it could pass a claim that is
// seconds old.
export function readAssignments(git: Git, from: Exclude<ReadFrom, "clone">, observed?: readonly ClaimRow[]) {
  const rows: Assignment[] = [], previous: Target[] = [];
  const warnings: string[] = [];
  const common = gitCommonDir(git);
  if (!common.ok) return { rows, previous, warnings: ["Assignments unavailable: " + common.reason] };
  if (existsSync(common.value)) {
    const workers = workersOf(common.value);
    if (!workers.ok) warnings.push("Workers unavailable: " + workers.reason);
    else for (const worker of workers.value) if (occupies(worker) && worker.kind === "execute")
      rows.push({ spec: worker.spec, phase: worker.target, holder: worker.title + " (" + worker.state + ")", version: worker.id,
        ...(from === "hub" && { display: workerDisplay(worker), holder: workerLabel(worker) }) });
  }
  const listing = from === "hub" ? undefined : askOrigin(git);
  if (!listing) {
    const known = observed ? { ok: true as const, value: observed } : knownClaims(git);
    if (known.ok) rows.push(...known.value.map(row => from === "hub" ? displayClaim(row) : assignmentOf(row)));
    else warnings.push("Assignments unavailable: " + known.reason);
  } else {
    const remote = listing.ok ? decodeOriginClaimListing(listing.value, () => CLAUDE_CODE_SOURCE) : listing;
    if (!remote.ok) warnings.push("Remote assignments unavailable: " + remote.reason);
    else for (const { document: { claim }, holder, sha } of remote.value) {
      if (publishedRevision(claim.ref.id, claim.workspace, holder)) {
        previous.push({ spec: claim.spec, phase: claim.phase, previous: sha });
        continue;
      }
      rows.push({ spec: claim.spec, phase: claim.phase, holder: sessionKey(claim.ref) + " at " + holder.user + "@" + holder.host, version: sha });
    }
    // One of this computer that origin doesn't show counts until a round says that it is gone.
    const known = knownClaims(git), seen = new Set(rows.map(({ version }) => version));
    if (!known.ok) warnings.push("Assignments unavailable: " + known.reason);
    else rows.push(...known.value.filter((claim) => isHere(claim) && !seen.has(claim.sha ?? "")).map(assignmentOf));
  }
  return { rows, previous, warnings };
}

function workerLabel(worker: Worker) {
  const app = APP_NAMES[hostKey(worker)];
  return worker.title + " (" + worker.state + ") · " + app;
}

function workerDisplay(worker: Worker): Assignment["display"] {
  const ref = worker.session && !worker.cloud ? sessionRefOf(worker.session) : undefined;
  return { kind: "worker", local: !worker.cloud, person: worker.launch?.person, ref: ref?.source.runtime === worker.host ? ref : undefined };
}

function displayClaim(row: ClaimRow): Assignment {
  const decoded = decodeClaimRecord(claimOfRow(row), CLAUDE_CODE_SOURCE);
  const ref = decoded.ok ? decoded.value.claim.ref : undefined;
  const label = ref ? appName(ref) + " " + ref.id : row.session;
  return { ...assignmentOf(row), holder: label + " at " + row.person + "@" + row.machine,
    display: { kind: "claim", local: isHere(row), person: row.person, ref } };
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
