import { existsSync } from "node:fs";
import { readIfPresent } from "../claims/atomic-file";
import { prClaimId } from "../claims/pr-claim";
import { claimFile, claimFromRecord, loadClaims, type Claim } from "../claims/store";
import { stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { crewId } from "../runtime/crew-host";
import type { ClaimFact } from "../runtime/liveness";
import { attemptFile } from "./pickup-evidence";
import { reservationOf, type ReservedWorker } from "./reservations-document";

export function reservedClaimFile(row: ReservedWorker): string {
  const { repository, target } = reservationOf(row);
  return claimFile(stateDirIn(repository, "claims"), target.spec, target.kind === "execute" ? target.id : prClaimId(target.id));
}

export function claimedBy(row: ReservedWorker, { sessionId }: Claim): boolean {
  if ("handle" in row) return sessionId === crewId(row.handle.session);
  if (row.session) return sessionId === crewId(row.session);
  return !!row.backgroundId && sessionId.startsWith(row.backgroundId);
}

// For a launch that only has its row left. A claim that cannot be read could be anybody's.
export function sessionHoldsClaim(repository: string, worker: string): boolean {
  const { claims, unreadable } = loadClaims(stateDirIn(repository, "claims"));
  return unreadable.length > 0 || claims.some(({ sessionId }) => sessionId.startsWith(worker + "-"));
}

// Taking a claim leaves a receipt that stays after its release. A worker releases its claim last, once its handoff is
// saved. A claim that cannot be read counts as held.
export function claimStateOf(row: ReservedWorker): ClaimFact {
  try {
    const bytes = readIfPresent(reservedClaimFile(row));
    const claim = bytes === undefined ? undefined : claimFromRecord(parseJson(bytes));
    if (bytes !== undefined && (!claim || claimedBy(row, claim))) return "held";
    return existsSync(attemptFile(reservationOf(row)) + ".claim") ? "released" : "none";
  } catch { return "held"; }
}
