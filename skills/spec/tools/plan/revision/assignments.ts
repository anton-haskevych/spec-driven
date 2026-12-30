import { existsSync } from "node:fs";
import type { ClaimRow } from "../../claims/claim-row";
import { claimOfRow, holderOfRow } from "../../claims/claim-row";
import { decodeClaimRecord } from "../../claims/document";
import { isHere, knownClaims } from "../../claims/on-this-computer";
import { gitCommonDir, type Git } from "../../core/git";
import { crewsOf } from "../../crew/read-workers";
import { hostKey, occupies, type CrewRun, type Worker } from "../../crew/rules/crews";
import { APP_NAMES, appName, cloudLaunch } from "../../runtime/identity";
import type { SessionRef } from "../../runtime/sessions";
import { CLAUDE_CODE_SOURCE, sessionRefOf } from "../../sessions/own";

export interface Assignment {
  spec: string;
  phase: string;
  holder: string;
  kind: "worker" | "claim";
  local: boolean;
  person?: string;
  ref?: SessionRef;
  // It runs in the cloud, where only the overseer of its crew can write to it. `crew`: the spec of that crew, when it has one.
  cloud?: { session?: string; overseer?: string; crew?: string };
}

// Who works where, as this computer knows it. It says whom a change concerns and stops nobody.
export function readAssignments(git: Git, observed?: readonly ClaimRow[]): { rows: Assignment[]; warnings: string[] } {
  const rows: Assignment[] = [], warnings: string[] = [];
  const common = gitCommonDir(git);
  if (!common.ok) return { rows, warnings: ["Assignments unavailable: " + common.reason] };
  if (existsSync(common.value)) {
    const crews = crewsOf(common.value);
    if (!crews.ok) warnings.push("Workers unavailable: " + crews.reason);
    else rows.push(...crews.value.workers.filter(worker => occupies(worker) && worker.kind === "execute")
      .map(worker => ofWorker(worker, crews.value.runs.find(({ id }) => id === worker.run))));
  }
  const claims = observed ? { ok: true as const, value: observed } : knownClaims(git);
  if (claims.ok) rows.push(...claims.value.map(ofClaim));
  else warnings.push("Assignments unavailable: " + claims.reason);
  return { rows, warnings };
}

function ofWorker(worker: Worker, run: CrewRun | undefined): Assignment {
  const { spec, target, title, state, session, host, launch } = worker;
  const ref = session && !worker.cloud ? sessionRefOf(session) : undefined;
  return { spec, phase: target, holder: title + " (" + state + ") · " + APP_NAMES[hostKey(worker)], kind: "worker", local: !worker.cloud, person: launch?.person,
    ref: ref?.source.runtime === host ? ref : undefined, ...(worker.cloud && { cloud: { session, overseer: run?.overseer, crew: run?.spec } }) };
}

function ofClaim(row: ClaimRow): Assignment {
  const decoded = decodeClaimRecord(claimOfRow(row), CLAUDE_CODE_SOURCE), { user, host } = holderOfRow(row);
  const ref = decoded.ok ? decoded.value.claim.ref : undefined;
  return { spec: row.spec, phase: row.phase, holder: (ref ? appName(ref) + " " + ref.id : row.session) + " at " + user + "@" + host, kind: "claim", local: isHere(row), person: user, ref,
    ...(cloudLaunch(row.session) !== undefined && { cloud: { session: row.session } }) };
}
