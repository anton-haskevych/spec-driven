import { workerTitle } from "./reservations-document";
import { createExclusive, readIfPresent } from "../claims/atomic-file";
import { crewHost } from "../runtime/crew-host";
import type { StartingWorker } from "./worker-ownership";
import { attemptFile, beforePickup } from "./pickup-evidence";
import { digest } from "./wait-state";

export function markUnsent(row: StartingWorker) {
  if (row.session?.source.runtime !== "codex" || !row.inputDigest || row.state !== "outcome-unknown") return;
  createExclusive(attemptFile(row.reservation) + ".unsent", digest(row), crypto.randomUUID());
}

export async function confirmedNonSend(row: StartingWorker) {
  const { reservation, session } = row;
  const host = crewHost();
  if (!host?.emptyRoot || host.revision !== reservation.revision || !session || !row.inputDigest
    || reservation.target.kind !== "execute" || row.backgroundId || reservation.checkout?.shutdown) return false;
  const current = () => beforePickup(reservation)
    && readIfPresent(attemptFile(reservation) + ".unsent") === digest(row);
  return current() && await host.emptyRoot(session, reservation.cwd, workerTitle(reservation.target)) && current();
}
