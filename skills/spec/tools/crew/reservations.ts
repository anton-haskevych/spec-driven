import { armPickup } from "./pickup-evidence";
import { identifyLauncher } from "../workspaces/interrupted-launch";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../core/result";
import type { VerifyLease } from "../workspaces/coordination";
import { CHANGED, UNSAFE, currentRun, transaction, type ReservationContext, type ReservationRequest, type Snapshot } from "./reservation-transaction";
export type { ReservationContext, ReservationRequest, RunCapacity } from "./reservation-transaction";
import { sameHost } from "../sessions/session-doc";
import { crewFull, machineFull } from "./slot-admission";
import { machineFree } from "./machine";
import { reservationOf, targetKey, type ReservedWorker } from "./reservations-document";
import {
  bootstrapPin, reconcileLaunch, type LaunchProof, type OwnedWorker, type StartingWorker, type WorkerControl,
} from "./worker-ownership";
import { reconcileWorker, type WorkerObservation } from "./worker-reconcile";

export function readWorkerReservations(ctx: ReservationContext): Promise<Result<ReservedWorker[]>> {
  return transaction(ctx, ({ run, workers }) => ({ ok: true, value: workers.filter(w => reservationOf(w).run === run.run) }));
}

export function executionRoom({ run, workers }: Snapshot, machine: string) {
  const local = workers.map(reservationOf).filter(r => r.target.kind === "execute");
  const active = local.filter(r => !run.ended?.has(r.launchKey));
  const machineBusy = run.otherMachineWorkers + active.filter(r => sameHost(r.machine, machine)).length;
  const occupied = active.filter(r => r.run === run.run).length;
  // A stopped attempt can retain its target and slot ID until close-out.
  const used = new Set(local.filter(r => r.run === run.run).map(r => r.slot));
  return { machineBusy, slots: Math.max(0, run.capsAfterUnreservedWork.workers - occupied), used };
}

type Admission = (room: ReturnType<typeof executionRoom>) => Result<string>;

function nextSlot({ run, workers }: Snapshot, request: ReservationRequest, admit?: Admission) {
  const fail = (reason: string) => ({ ok: false, reason } as const);
  const active = workers.map(reservationOf);
  const { target, machine } = request;
  if (active.some(r => targetKey(r.target) === targetKey(target))) return fail("worker target already reserved");
  const caps = run.capsAfterUnreservedWork;
  const cap = target.kind === "execute" ? caps.workers : caps.babysitters;
  if (!Number.isSafeInteger(cap) || cap < 0) return UNSAFE;
  const room = target.kind === "execute" ? executionRoom({ run, workers }, machine) : undefined;
  let key: string | undefined;
  if (room) {
    const others = run.otherMachineWorkers;
    if (!Number.isSafeInteger(others) || others < 0) return UNSAFE;
    if (admit) {
      const decision = admit(room);
      if (!decision.ok) return decision;
      key = decision.value;
    } else if (!machineFree(room.machineBusy)) return machineFull;
  }
  const used = room?.used ?? new Set(active.filter(r => r.run === run.run && r.target.kind === target.kind).map(r => r.slot));
  if (room ? !room.slots : used.size >= cap) return crewFull;
  let slot = 1;
  while (used.has(slot)) slot++;
  return { ok: true, value: slot, key } as const;
}

export function reserveWorker(ctx: ReservationContext, input: ReservationRequest, admit?: Admission): Promise<Result<StartingWorker>> {
  const request = structuredClone(input);
  Object.freeze(request.source);
  Object.freeze(request.target);
  Object.freeze(request);
  return transaction(ctx, snapshot => {
    const slot = nextSlot(snapshot, request, admit);
    if (!slot.ok) return slot;
    const { repository, run, generation } = snapshot.run;
    const launchKey = slot.key ?? crypto.randomUUID();
    const launcher = ctx.ordinary && !run.startsWith("independent/") && identifyLauncher(repository, launchKey, ctx.runner);
    const reservation = { ...request, repository, run, generation, slot: slot.value, launchKey, ...(launcher && { launcher }) };
    const worker: StartingWorker = { state: "starting", reservation };
    snapshot.workers.push(worker);
    return { ok: true, value: worker };
  }, request);
}

type Capacity = { capacity: "hold"; worker: ReservedWorker } | { capacity: "release" };

function reconcile<T extends Capacity>(
  ctx: ReservationContext, expected: ReservedWorker, decide: (verify: VerifyLease) => T | Promise<T | typeof CHANGED>,
): Promise<Result<T>> {
  return transaction<T>(ctx, async ({ workers, run }, verify) => {
    const index = workers.findIndex(w => isDeepStrictEqual(w, expected));
    if (index < 0 || reservationOf(expected).run !== run.run) return CHANGED;
    const decision = await decide(verify);
    if ("ok" in decision) return decision;
    if (decision.capacity === "hold") workers[index] = decision.worker;
    else workers.splice(index, 1);
    return { ok: true, value: decision };
  });
}

export function recoverWorkerLaunch(ctx: ReservationContext, expected: StartingWorker, proof?: LaunchProof) {
  const saved = structuredClone({ expected, proof });
  return reconcile(ctx, saved.expected, () => reconcileLaunch(saved.expected, saved.proof));
}

export function observeReservedWorker(ctx: ReservationContext, expected: OwnedWorker, read?: WorkerObservation, request?: WorkerControl) {
  const saved = structuredClone({ expected, read, request });
  return reconcile(ctx, saved.expected, () => reconcileWorker(saved.expected, saved.read, saved.request));
}

export function sampleReservedWorker(
  ctx: ReservationContext, expected: OwnedWorker,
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

export function recordNativeRoot(ctx: ReservationContext, expected: StartingWorker, session: NonNullable<StartingWorker["session"]>, inputDigest: string) {
  return transaction(ctx, ({ workers }) => {
    const r = expected.reservation;
    const index = workers.findIndex(row => isDeepStrictEqual(row, expected));
    if (index < 0 || !ctx.background || expected.state !== "outcome-unknown" || expected.session
      || r.run !== ctx.run || r.generation !== ctx.generation || r.source.runtime !== "codex"
      || !isDeepStrictEqual(session.source, r.source)) return CHANGED;
    const reservation = r.checkout
      ? { ...r, checkout: { ...r.checkout, bootstrap: bootstrapPin(r, session, inputDigest) } } : r;
    if (r.target.kind === "execute" && reservation.checkout?.bootstrap && reservation.checkout.progress)
      reservation.checkout.admission = armPickup(reservation);
    const next = { ...expected, reservation, session, inputDigest };
    workers[index] = next;
    return { ok: true, value: next };
  }, undefined, expected.reservation, "receipt");
}

export function recordNativeJob(ctx: ReservationContext, expected: ReservedWorker, next?: OwnedWorker) {
  return transaction(ctx, ({ workers }) => {
    const index = workers.findIndex(row => isDeepStrictEqual(row, expected));
    const reservation = reservationOf(expected);
    if (index < 0 || !ctx.background || reservation.run !== ctx.run || reservation.generation !== ctx.generation
      || reservation.source.runtime !== "codex") return CHANGED;
    if (next) {
      if (expected.state !== "outcome-unknown" || (expected.session && !isDeepStrictEqual(expected.session, next.handle.session))
        || !isDeepStrictEqual(next.handle.reservation, reservation)) return CHANGED;
      workers[index] = next;
    } else {
      if (expected.state !== "owned") return CHANGED;
      workers.splice(index, 1);
    }
    return { ok: true, value: true };
  }, undefined, next?.handle.reservation ?? reservationOf(expected), next ? "receipt" : "launch");
}

export function unboundStart(row: ReservedWorker): row is StartingWorker {
  return row.state === "starting" && !row.session && !row.backgroundId && !row.inputDigest
    && !row.reservation.checkout && row.reservation.cwd === row.reservation.repository && !row.reservation.run.startsWith("independent/");
}

export function updateBackground(ctx: ReservationContext, expected: StartingWorker, next: StartingWorker | undefined) {
  const withdraw = !next && unboundStart(expected);
  const receipt = expected.state === "outcome-unknown" && next?.state === "outcome-unknown"
    && next.backgroundId && isDeepStrictEqual(next.reservation, expected.reservation);
  return transaction(ctx, ({ workers }) => {
    const index = workers.findIndex(row => isDeepStrictEqual(row, expected));
    if (index < 0 || expected.reservation.run !== ctx.run || (expected.reservation.source.runtime !== "claude" && !ctx.run.startsWith("independent/") && (!ctx.background || expected.state !== "starting" || next?.backgroundId))) return CHANGED;
    if (next) {
      const reservation = { ...expected.reservation, cwd: next.reservation.cwd };
      if (expected.state === "starting" && next.reservation.checkout) reservation.checkout = next.reservation.checkout;
      if (!isDeepStrictEqual(next.reservation, reservation)) return CHANGED;
      if (workers.some((row, i) => i !== index && reservationOf(row).cwd === reservation.cwd)) return CHANGED;
      workers[index] = next;
    } else workers.splice(index, 1);
    return { ok: true, value: true };
  }, undefined, next?.reservation ?? expected.reservation, withdraw ? "withdraw" : receipt ? "receipt" : "launch");
}
