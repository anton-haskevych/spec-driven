import { workerTitle } from "./reservations-document";
import { checkoutPaths, gitAt } from "../core/git";
import { readPlansAt } from "../plan/read-plans";
import type { CrewDeps } from "./deps";
import { canDispatch } from "./ordinary-capacity";
import type { ReservationContext } from "./reservations";
import { recoveryProblem } from "./worker-progress";
import { createExclusive, readIfPresent } from "../claims/atomic-file";
import { crewHost } from "../runtime/crew-host";
import type { StartingWorker, WorkerReservation } from "./worker-ownership";
import { attemptFile, beforePickup } from "./pickup-evidence";
import { digest } from "./wait-state";

export function markUnsent(row: StartingWorker) {
  if (row.session?.source.runtime !== "codex" || !row.inputDigest || row.state !== "outcome-unknown") return;
  createExclusive(attemptFile(row.reservation) + ".unsent", digest(row), crypto.randomUUID());
}

export async function confirmedNonSend(row: StartingWorker) {
  const { reservation, session } = row;
  const host = crewHost();
  if (!host?.emptyRoot || !session || !row.inputDigest
    || reservation.target.kind !== "execute" || row.backgroundId || reservation.checkout?.shutdown) return false;
  const current = () => beforePickup(reservation)
    && readIfPresent(attemptFile(reservation) + ".unsent") === digest(row);
  return current() && await host.emptyRoot(session, reservation.cwd, workerTitle(reservation.target)) && current();
}

function sameCheckout(r: WorkerReservation, deps: CrewDeps) {
  if (!r.checkout || !canDispatch(r.repository, r.target, r.cwd)) return false;
  const git = gitAt(r.cwd, deps.runner);
  const paths = checkoutPaths(git);
  if (paths?.top !== r.cwd || paths.common !== r.repository) return false;
  const branch = git.out(["branch", "--show-current"]);
  const head = git.out(["rev-parse", "HEAD"]);
  return branch.ok && branch.value === r.checkout.branch && head.ok && head.value === r.checkout.head;
}

export function unchangedPreparation(ctx: ReservationContext, reservation: WorkerReservation, deps: CrewDeps) {
  const git = gitAt(reservation.cwd, deps.runner);
  const status = git.out(["status", "--porcelain"]);
  return ctx.controlCurrent?.() && sameCheckout(reservation, deps) && status.ok && !status.value
    && !recoveryProblem(git, reservation, readPlansAt(reservation.cwd, deps, deps.now()), true);
}
