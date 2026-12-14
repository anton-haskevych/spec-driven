import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { acquireClaimLock } from "../claims/atomic-file";
import type { Result } from "../core/result";
import { sameSource } from "../runtime/identity";
import { machineIndex, unavailable } from "./machine-index";
import { participants } from "./machine-participants";
import { reserveWorker, type ReservationContext, type ReservationRequest } from "./reservations";
import { reservationOf } from "./reservations-document";
import type { StartingWorker } from "./worker-ownership";

const BUSY = { ok: false, reason: "machine capacity lease unavailable; reconcile before retrying" } as const;

export async function reserveOnMachine(
  directory: string, ctx: ReservationContext, request: ReservationRequest,
): Promise<Result<StartingWorker>> {
  if (request.target.kind === "babysit") return reserveWorker(ctx, request);
  try {
    if (!machineIndex(directory)) return unavailable;
    const lock = acquireClaimLock(join(directory, "crew-capacity"));
    if (!lock) return BUSY;
    try {
      const index = machineIndex(directory);
      if (!index || index.machine !== request.machine || !index.repositories.includes(ctx.repository)
        || !index.configured.some(s => sameSource(s, request.source))) return unavailable;
      const current = () => lock.current() && machineIndex(directory)?.revision === index.revision;
      let membership: ReturnType<typeof participants>;
      const saved = await reserveWorker({
        ...ctx,
        machineCurrent: () => (!ctx.machineCurrent || ctx.machineCurrent()) && current()
          && !!membership && isDeepStrictEqual(membership, participants(index, false)),
        async refresh(verify, candidate) {
          const refreshed = await ctx.refresh(() => current() ? verify() : BUSY, candidate);
          if (!refreshed.ok) return refreshed;
          membership = participants(index, false);
          if (!membership) return unavailable;
          const seen = refreshed.value.otherRepositoryReservations ?? [];
          const foreign = [...membership.workers].flatMap(([repository, workers]) =>
            repository === ctx.repository ? [] : workers.map(reservationOf));
          if (foreign.length !== seen.length || foreign.some(row => !seen.some(r =>
            isDeepStrictEqual({ ...row, machine: index.machine }, r)))) return unavailable;
          return refreshed;
        },
      }, request);
      return current() ? saved : BUSY;
    } finally { lock.release(); }
  } catch { return BUSY; }
}
