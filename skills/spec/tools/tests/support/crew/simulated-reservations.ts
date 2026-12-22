import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../../core/result";
import type { ReservationContext } from "../../../crew/reservations";
import { CHANGED, currentRun, transaction } from "../../../crew/reservation-transaction";
import { reservationOf, type ReservedWorker } from "../../../crew/reservations-document";
import type { OwnedWorker, StartingWorker, WorkerControl } from "../../../crew/worker-ownership";
import type { WorkerObservation } from "../../../crew/worker-observation";
import type { VerifyLease } from "../../../workspaces/coordination";
import type { CheckHeldPr } from "./held-pr-close-out";
import { reconcileLaunch, type LaunchProof } from "./launch-proof";
import { reconcileWorker } from "./worker-reconcile";

// The managed crew simulation drives rows through these. Production records and removes rows in crew/reservations.ts.
export interface SimulatedContext extends ReservationContext {
  checkPr?: CheckHeldPr;
  beforeRemoval?(worker: ReservedWorker): boolean;
}

type Capacity = { capacity: "hold"; worker: ReservedWorker } | { capacity: "release" };

function reconcile<T extends Capacity>(
  ctx: SimulatedContext, expected: ReservedWorker, decide: (verify: VerifyLease) => T | Promise<T | typeof CHANGED>,
): Promise<Result<T>> {
  return transaction<T>(ctx, async ({ workers, run }, verify) => {
    const index = workers.findIndex(w => isDeepStrictEqual(w, expected));
    if (index < 0 || reservationOf(expected).run !== run.run) return CHANGED;
    const decision = await decide(verify);
    if ("ok" in decision) return decision;
    if (decision.capacity === "hold") workers[index] = decision.worker;
    else {
      if (ctx.beforeRemoval && workers.length === 1 && !ctx.beforeRemoval(expected)) return CHANGED;
      workers.splice(index, 1);
      return { ok: true, value: decision, removal: { kind: "withdrawn" } };
    }
    return { ok: true, value: decision };
  });
}

export function recoverWorkerLaunch(ctx: SimulatedContext, expected: StartingWorker, proof?: LaunchProof) {
  const saved = structuredClone({ expected, proof });
  return reconcile(ctx, saved.expected, () => reconcileLaunch(saved.expected, saved.proof));
}

export function observeReservedWorker(ctx: SimulatedContext, expected: OwnedWorker, read?: WorkerObservation, request?: WorkerControl) {
  const saved = structuredClone({ expected, read, request });
  return reconcile(ctx, saved.expected, () => reconcileWorker(saved.expected, saved.read, saved.request));
}

export function sampleReservedWorker(
  ctx: SimulatedContext, expected: OwnedWorker,
  observe: (receipt?: WorkerObservation["control"]) => Promise<WorkerObservation | undefined>,
  request?: WorkerControl,
  dispatch?: (refresh: () => Promise<boolean>, stillReserved: () => boolean) => Promise<WorkerObservation | undefined>,
) {
  const saved = structuredClone({ expected, request });
  return reconcile(ctx, saved.expected, async verify => {
    if (!verify().ok) return CHANGED;
    let valid = true;
    const current = async () => {
      valid = valid && verify().ok;
      if (!valid) return false;
      const refreshed = await ctx.refresh(verify);
      valid = refreshed.ok && currentRun(saved.expected.handle.reservation, refreshed.value, []) && verify().ok;
      return valid;
    };
    const read = saved.expected.state === "superseded" ? undefined : await (dispatch ? dispatch(current, () => valid && verify().ok) : observe());
    if (!await current()) return CHANGED;
    const decision = reconcileWorker(saved.expected, read, saved.request, ctx.checkPr);
    if (decision.capacity !== "release") return decision;
    const confirm = (fresh?: WorkerObservation) => {
      const confirmed = reconcileWorker(saved.expected, fresh, undefined, ctx.checkPr);
      if (confirmed.capacity === "release" && (!isDeepStrictEqual(read?.completion, fresh?.completion)
        || !isDeepStrictEqual(decision.verdict, confirmed.verdict))) return CHANGED;
      return confirmed;
    };
    const fresh = await observe(read?.control);
    if (!await current()) return CHANGED;
    const confirmed = confirm(fresh);
    if ("ok" in confirmed || confirmed.capacity !== "release" || !ctx.controlCurrent) return confirmed;
    // The authority refresh can outlast the observed turn. Finish under the synchronous control fence.
    return confirm(await observe(read?.control));
  });
}
