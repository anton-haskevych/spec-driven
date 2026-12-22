import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { changeIfUnchanged, readIfPresent } from "../claims/atomic-file";
import { prClaimId } from "../claims/pr-claim";
import { claimFile, claimFromRecord, loadClaims, type Claim } from "../claims/store";
import { stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { crewId } from "../runtime/crew-host";
import type { ClaimFact } from "../runtime/liveness";
import { readReservations } from "./machine-participants";
import { attemptFile } from "./pickup-evidence";
import type { WorkerReservation } from "./worker-ownership";
import { reservationOf, type ReservedWorker } from "./reservations-document";

export function reservedClaimFile(row: ReservedWorker): string {
  const { repository, target } = reservationOf(row);
  return claimFile(stateDirIn(repository, "claims"), target.spec, target.kind === "execute" ? target.id : prClaimId(target.id));
}

export function claimedBy(row: ReservedWorker, { sessionId }: Pick<Claim, "sessionId">): boolean {
  if ("handle" in row) return sessionId === crewId(row.handle.session);
  if (row.session) return sessionId === crewId(row.session);
  return !!row.backgroundId && sessionId.startsWith(row.backgroundId);
}

// For a launch that only has its row left. A claim that cannot be read could be anybody's.
export function sessionHoldsClaim(repository: string, worker: string): boolean {
  const { claims, unreadable } = loadClaims(stateDirIn(repository, "claims"));
  return unreadable.length > 0 || claims.some(({ sessionId }) => sessionId.startsWith(worker + "-"));
}

const claimReceipt = (reservation: WorkerReservation) => attemptFile(reservation) + ".claim";
export const tookClaim = (reservation: WorkerReservation) => existsSync(claimReceipt(reservation));

// An execute worker leaves its receipt through bindClaim, which also lets it resume. A babysitter resumes on the claim
// itself, so its receipt only says that it took one.
export function recordPrClaim(repository: string, { spec, phase, sessionId, workspace }: Pick<Claim, "spec" | "phase" | "sessionId" | "workspace">): void {
  const row = readReservations(repository)?.find(saved => {
    const { target, cwd } = reservationOf(saved);
    return target.kind === "babysit" && target.spec === spec && prClaimId(target.id) === phase && cwd === workspace && claimedBy(saved, { sessionId });
  });
  if (!row) return;
  const file = claimReceipt(reservationOf(row));
  mkdirSync(dirname(file), { recursive: true });
  changeIfUnchanged(file, undefined, "taken by " + sessionId);
}

// Taking a claim leaves a receipt that stays after its release. A worker releases its claim last, once its handoff is
// saved. A claim that cannot be read counts as held.
export function claimStateOf(row: ReservedWorker): ClaimFact {
  try {
    const bytes = readIfPresent(reservedClaimFile(row));
    const claim = bytes === undefined ? undefined : claimFromRecord(parseJson(bytes));
    if (bytes !== undefined && (!claim || claimedBy(row, claim))) return "held";
    return tookClaim(reservationOf(row)) ? "released" : "none";
  } catch { return "held"; }
}
