import type { Result } from "../core/result";
import { transaction, type ReservationContext } from "../crew/reservation-transaction";
import { reservationOf, type ReservedWorker } from "../crew/reservations-document";

// This run's workers, read through the same transaction every change uses.
export function readWorkerReservations(ctx: ReservationContext): Promise<Result<ReservedWorker[]>> {
  return transaction(ctx, ({ run, workers }) => ({ ok: true, value: workers.filter(w => reservationOf(w).run === run.run) }));
}
