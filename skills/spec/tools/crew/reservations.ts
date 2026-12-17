import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, readIfPresent } from "../claims/atomic-file";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { writerInstance } from "../core/writer-instance";
import { carryReservations } from "./reservation-instance";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { withCrewLease, withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import type { CheckHeldPr } from "./worker-reconcile";
import { sameHost } from "../sessions/session-doc";
import { machineFree } from "./machine";
import { reservationDocument, reservationOf, targetKey, type ReservedWorker } from "./reservations-document";
import type { Caps } from "./run-state";
import {
  reconcileLaunch, type LaunchProof, type OwnedWorker, type StartingWorker, type WorkerControl, type WorkerReservation,
} from "./worker-ownership";
import { reconcileWorker, type WorkerObservation } from "./worker-reconcile";

type Run = Pick<WorkerReservation, "repository" | "run" | "generation">;
export type ReservationRequest = Omit<WorkerReservation, keyof Run | "slot" | "launchKey">;

export interface RunCapacity extends Run {
  capsAfterUnreservedWork: Caps;
  otherMachineWorkers: number;
  otherRepositoryReservations?: readonly WorkerReservation[];
}

export interface ReservationContext extends Run {
  projectDir: string;
  runner: Runner;
  checkPr?: CheckHeldPr;
  controlCurrent?(): boolean;
  beforeRemoval?(worker: ReservedWorker): boolean;
  machineCurrent?(): boolean;
  background?: true;
  ordinary?: boolean;
  refresh(verifyLease: VerifyLease, request?: ReservationRequest): Promise<Result<RunCapacity>>;
}

interface Snapshot {
  run: RunCapacity;
  workers: ReservedWorker[];
}

type Operation<T> = (snapshot: Snapshot, verify: VerifyLease) => Result<T> | Promise<Result<T>>;

const CHANGED = { ok: false, reason: "worker reservation or run changed; reconcile before retrying" } as const;
const UNSAFE = { ok: false, reason: "unverified worker reservations; preserve capacity" } as const;

function currentRun(ctx: Run, current: RunCapacity, workers: readonly ReservedWorker[]): boolean {
  return ctx.run === current.run && ctx.repository === current.repository && ctx.generation === current.generation
    && workers.map(reservationOf).every(r => r.run !== ctx.run || r.generation === ctx.generation);
}

function safePath(dir: string, file: string): boolean {
  const folder = lstatSync(dir, { throwIfNoEntry: false });
  if (!folder) return true;
  if (!folder.isDirectory()) return false;
  const entry = lstatSync(file, { throwIfNoEntry: false });
  return (!entry || entry.isFile()) && !lstatSync(file + "." + process.pid, { throwIfNoEntry: false });
}

function commit(file: string, text: string | undefined, workers: ReservedWorker[], repository: string): boolean {
  if (workers.length === 0) return text === undefined || changeIfUnchanged(file, text);
  const next = JSON.stringify({ schemaVersion: 1, workers });
  if (next === text) return true;
  if (!reservationDocument(next, repository)) return false;
  const carry = carryReservations(file, repository, text, workers);
  return changeIfUnchanged(file, text, next) && (!carry || carry(next));
}

async function transaction<T>(ctx: ReservationContext, operation: Operation<T>, request?: ReservationRequest): Promise<Result<T>> {
  const { projectDir, runner, repository, run, generation } = ctx;
  const lease = ctx.background ? withCrewLease : withWorkspaceLease;
  return lease(projectDir, runner, async (verifyLease) => {
    try {
      const common = gitCommonDir(gitAt(projectDir, runner));
      if (!common.ok || realpathSync(common.value) !== repository) return CHANGED;
      const dir = stateDirIn(repository, "crew");
      const file = join(dir, "reservations.json");
      if (!safePath(dir, file)) return UNSAFE;
      const text = readIfPresent(file);
      const instance = text === undefined ? undefined : writerInstance(file);
      const workers = text === undefined ? [] : reservationDocument(text, repository);
      if (!workers) return UNSAFE;

      const current = await ctx.refresh(verifyLease, request);
      if (!current.ok) return current;
      if (!currentRun({ repository, run, generation }, current.value, workers)) return CHANGED;
      const verify: VerifyLease = () => {
        const held = verifyLease();
        if (!held.ok) return held;
        return safePath(dir, file) && readIfPresent(file) === text
          && (!instance || isDeepStrictEqual(instance, writerInstance(file))) ? held : CHANGED;
      };
      const result = await operation({ run: current.value, workers }, verify);
      if (!result.ok) return result;
      if (ctx.controlCurrent && !ctx.controlCurrent()) return CHANGED;
      const held = verify();
      if (!held.ok) return held;
      if (ctx.machineCurrent && !ctx.machineCurrent()) return CHANGED;
      if (!verify().ok) return CHANGED;
      if (workers.length && text === undefined) mkdirSync(dir, { recursive: true });
      if (ctx.beforeRemoval && text && !workers.length) {
        const previous = reservationDocument(text, repository);
        if (previous?.length !== 1 || !previous[0] || !ctx.beforeRemoval(previous[0]) || !verify().ok) return CHANGED;
      }
      return commit(file, text, workers, repository) ? result : CHANGED;
    } catch {
      return UNSAFE;
    }
  });
}

export function readWorkerReservations(ctx: ReservationContext): Promise<Result<ReservedWorker[]>> {
  return transaction(ctx, ({ run, workers }) => ({ ok: true, value: workers.filter(w => reservationOf(w).run === run.run) }));
}

function nextSlot({ run, workers }: Snapshot, request: ReservationRequest): Result<number> {
  const active = workers.map(reservationOf);
  const { target, machine } = request;
  if (active.some(r => targetKey(r.target) === targetKey(target))) return { ok: false, reason: "worker target already reserved" };
  const caps = run.capsAfterUnreservedWork;
  const cap = target.kind === "execute" ? caps.workers : caps.babysitters;
  if (!Number.isSafeInteger(cap) || cap < 0) return UNSAFE;
  if (target.kind === "execute") {
    const others = run.otherMachineWorkers;
    if (!Number.isSafeInteger(others) || others < 0) return UNSAFE;
    const local = active.filter(r => sameHost(r.machine, machine) && r.target.kind === "execute");
    if (!machineFree(others + local.length)) return { ok: false, reason: "machine capacity reached" };
  }
  const used = new Set(active.filter(r => r.run === run.run && r.target.kind === target.kind).map(r => r.slot));
  if (used.size >= cap) return { ok: false, reason: "crew capacity reached" };
  let slot = 1;
  while (used.has(slot)) slot++;
  return { ok: true, value: slot };
}

export function reserveWorker(ctx: ReservationContext, input: ReservationRequest): Promise<Result<StartingWorker>> {
  const request = structuredClone(input);
  Object.freeze(request.source);
  Object.freeze(request.target);
  Object.freeze(request);
  return transaction(ctx, snapshot => {
    const slot = nextSlot(snapshot, request);
    if (!slot.ok) return slot;
    const { repository, run, generation } = snapshot.run;
    const reservation = { ...request, repository, run, generation, slot: slot.value, launchKey: crypto.randomUUID() };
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

export function recordNativeJob(ctx: ReservationContext, expected: ReservedWorker, next?: OwnedWorker) {
  return transaction(ctx, ({ workers }) => {
    const index = workers.findIndex(row => isDeepStrictEqual(row, expected));
    const reservation = reservationOf(expected);
    if (index < 0 || !ctx.background || reservation.run !== ctx.run || reservation.generation !== ctx.generation
      || reservation.source.runtime !== "codex") return CHANGED;
    if (next) {
      if (expected.state !== "outcome-unknown" || !isDeepStrictEqual(next.handle.reservation, reservation)) return CHANGED;
      workers[index] = next;
    } else {
      if (expected.state !== "owned") return CHANGED;
      workers.splice(index, 1);
    }
    return { ok: true, value: true };
  });
}

export function updateBackground(ctx: ReservationContext, expected: StartingWorker, next: StartingWorker | undefined) {
  return transaction(ctx, ({ workers }) => {
    const index = workers.findIndex(row => isDeepStrictEqual(row, expected));
    if (index < 0 || expected.reservation.run !== ctx.run || (expected.reservation.source.runtime !== "claude" && !ctx.run.startsWith("independent/") && (!ctx.background || expected.state !== "starting" || next?.backgroundId))) return CHANGED;
    if (next) {
      const reservation = { ...expected.reservation, cwd: next.reservation.cwd };
      if (reservation.source.runtime === "codex" && next.reservation.checkout) reservation.checkout = next.reservation.checkout;
      if (!isDeepStrictEqual(next.reservation, reservation)) return CHANGED;
      if (workers.some((row, i) => i !== index && reservationOf(row).cwd === reservation.cwd)) return CHANGED;
      workers[index] = next;
    } else workers.splice(index, 1);
    return { ok: true, value: true };
  });
}
