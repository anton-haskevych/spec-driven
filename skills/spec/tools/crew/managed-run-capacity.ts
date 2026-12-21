import { awaitAdmission, contention, yieldWriter } from "../workspaces/admission";
import { capacityLock } from "./capacity-lock";
import { isDeepStrictEqual } from "node:util";
import { slotAdmission } from "./slot-admission";
import type { Result } from "../core/result";
import { prClaimId } from "../claims/pr-claim";
import { sameSource } from "../runtime/identity";
import { reconcileEnrollment, machineIndex, unavailable } from "./machine-index";
import { participants } from "./machine-participants";
import { reserveWorker, type ReservationContext, type ReservationRequest } from "./reservations";
import { reservationOf } from "./reservations-document";
import { CHANGED } from "./reservation-transaction";
import type { StartingWorker } from "./worker-ownership";

const BUSY = { ok: false, reason: "machine capacity lease unavailable; reconcile before retrying" } as const;

export async function reserveOnMachine(
  directory: string, ctx: ReservationContext, request: ReservationRequest,
): Promise<Result<StartingWorker>> {
  const reserve = () => reserveOnce(directory, ctx, request);
  return ctx.ordinary ? awaitAdmission("reserve " + request.target.spec + " " + request.target.id, reserve, yieldWriter) : reserve();
}

async function reserveOnce(directory: string, ctx: ReservationContext, request: ReservationRequest) {
  if (request.target.kind === "babysit") return reserveWorker(ctx, request);
  try {
    if (!reconcileEnrollment(directory) || !machineIndex(directory)) return unavailable;
    const lock = capacityLock(directory, ctx.ordinary);
    if (!lock) return contention(BUSY.reason);
    try {
      const index = machineIndex(directory);
      if (!index || index.machine !== request.machine || !index.repositories.includes(ctx.repository)
        || !index.configured.some(s => sameSource(s, request.source))) return unavailable;
      const current = () => lock.current() && machineIndex(directory)?.revision === index.revision;
      const snapshot = () => participants(index, ctx.ordinary ? "ordinary" : false);
      const comparable = (records: ReturnType<typeof participants>) => {
        if (!ctx.ordinary || !records) return records;
        const { spec, kind, id } = request.target;
        const phase = kind === "execute" ? id : prClaimId(id);
        return { ...records, claims: records.claims.filter(({ claim, repository }) => repository === ctx.repository && claim.spec === spec && claim.phase === phase) };
      };
      const membership = snapshot();
      if (!membership) return unavailable;
      const slots = slotAdmission(index, membership, current);
      let inventoryChangedBeforeCommit = false;
      const saved = await reserveWorker({
        ...ctx,
        machineCurrent() {
          if ((ctx.machineCurrent && !ctx.machineCurrent()) || !current()) return false;
          const fresh = snapshot();
          if (!fresh) return false;
          inventoryChangedBeforeCommit = !isDeepStrictEqual(comparable(membership), comparable(fresh));
          return !inventoryChangedBeforeCommit;
        },
        async refresh(verify, candidate) {
          const refreshed = await ctx.refresh(() => current() ? verify() : BUSY, candidate, membership);
          if (!refreshed.ok) return refreshed;
          const seen = refreshed.value.otherRepositoryReservations ?? [];
          const foreign = [...membership.workers].flatMap(([repository, workers]) =>
            repository === ctx.repository ? [] : workers.map(reservationOf));
          if (foreign.length !== seen.length || foreign.some(row => !seen.some(r =>
            isDeepStrictEqual({ ...row, machine: index.machine }, r)))) return unavailable;
          return refreshed;
        },
      }, request, room => slots.enter(ctx, request.target, room));
      if (ctx.ordinary && saved === CHANGED && inventoryChangedBeforeCommit && current()) return contention(saved.reason);
      if (saved.ok) slots.consume(saved.value.reservation.launchKey);
      return current() ? saved : BUSY;
    } finally { lock.release(); }
  } catch { return BUSY; }
}
