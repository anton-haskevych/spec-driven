import { stateDirIn, gitAt } from "../core/git";
import { loadClaims, type Claim } from "../claims/store";
import { prClaimGroup } from "../claims/pr-claim";
import { describeLiveness, livenessOf } from "../runtime/liveness";
import { currentReadings } from "./held-work";
import { releaseExactClaim } from "./claim-recovery";
import type { CrewDeps } from "./deps";
import { independent, settleIndependent } from "./independent";
import { readReservations } from "./machine-participants";
import { reservationOf, targetKey, workerTitle, type ReservedWorker } from "./reservations-document";
import { workerLiveness } from "./release-worker";
import { claimFacts, type CodexReading } from "./worker-facts";
import type { WorkerReservation } from "./worker-ownership";

export interface SettledClaims {
  released: boolean;
  done: string[];
  waiting: string[];
}

// Sessions nobody launched, so no run closes them: one that took its phase itself, and a claim without any
// reservation. Left alone, their claim would refuse every launch of that phase.
export async function settleClaims(root: string, repository: string, deps: CrewDeps, codex: readonly CodexReading[]): Promise<SettledClaims> {
  const result: SettledClaims = { released: false, done: [], waiting: [] };
  const record = (title: string, state: string, outcome: { ok: boolean; reason?: string }) => {
    result.released ||= outcome.ok;
    if (outcome.ok) result.done.push("Settled: " + title + " · its session is " + state + ". The phase is free again.");
    else result.waiting.push("Waiting: " + title + " · " + outcome.reason + ". Only this work waits. Checked again on the next tick. Nothing to do.");
  };
  const workers = readReservations(repository);
  if (!workers) return result;
  for (const worker of workers.filter(independent)) {
    const liveness = workerLiveness(deps, { worker, codex });
    if (liveness.kind === "ended") record(workerTitle(reservationOf(worker).target), describeLiveness(liveness), await settleIndependent(root, deps, worker, "claim too"));
  }
  const left = readReservations(repository);
  if (!left) return result;
  const loose = loadClaims(stateDirIn(repository, "claims")).claims.filter(claim => !left.some(row => holds(row, claim)));
  const judge = (claims: readonly Claim[]) => {
    const readings = currentReadings(deps, repository, codex);
    return new Map(claims.map((claim) => [claim.sessionId, livenessOf(claimFacts(readings, { claim, status: "unknown" }))]));
  };
  const judged = judge(loose);
  for (const claim of loose) {
    const liveness = judged.get(claim.sessionId);
    if (liveness?.kind !== "ended") continue;
    const released = releaseExactClaim(gitAt(root, deps.runner), repository, claim, deps.machine?.host ?? "",
      () => judge([claim]).get(claim.sessionId)?.kind === "ended");
    if (released.kind !== "none") record(workerTitle(targetOf(claim)), describeLiveness(liveness), released.kind === "refused" ? { ok: false, reason: released.reason } : { ok: true });
  }
  return result;
}

function targetOf({ spec, phase }: Claim): WorkerReservation["target"] {
  const group = prClaimGroup(phase);
  return group === undefined ? { kind: "execute", spec, id: phase } : { kind: "babysit", spec, id: group };
}

// Closing that reservation comes first. It releases this claim as well when it is the same worker's.
function holds(row: ReservedWorker, claim: Claim): boolean {
  const { target, cwd } = reservationOf(row);
  return cwd === claim.workspace || targetKey(target) === targetKey(targetOf(claim));
}
