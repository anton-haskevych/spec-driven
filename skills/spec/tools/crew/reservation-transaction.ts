import { awaitAdmission, yieldWriter } from "../workspaces/admission";
import type { participants } from "./machine-participants";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, readIfPresent } from "../claims/atomic-file";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { writerInstance } from "../core/writer-instance";
import { launchScope, type ReservationAccess } from "./pickup-scope";
import { carryReservations } from "./reservation-instance";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { withCrewLease, withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import type { CheckHeldPr } from "./worker-reconcile";
import { reservationDocument, reservationOf, type ReservedWorker } from "./reservations-document";
import type { Caps } from "./run-state";
import type { StartingWorker, WorkerReservation } from "./worker-ownership";

type Run = Pick<WorkerReservation, "repository" | "run" | "generation">;
export type ReservationRequest = Omit<WorkerReservation, keyof Run | "slot" | "launchKey">;

export interface RunCapacity extends Run {
  capsAfterUnreservedWork: Caps;
  otherMachineWorkers: number;
  ended?: ReadonlySet<string>;
  sources?: string[];
  terminal?: StartingWorker[];
  otherRepositoryReservations?: readonly WorkerReservation[];
}

export interface ReservationContext extends Run {
  projectDir: string;
  runner: Runner;
  checkPr?: CheckHeldPr;
  controlCurrent?(): boolean;
  beforeRemoval?(worker: ReservedWorker): boolean;
  retireClaim?(current: () => boolean): boolean;
  machineCurrent?(): boolean;
  background?: true;
  ordinary?: boolean;
  refresh(verifyLease: VerifyLease, request?: ReservationRequest, records?: ReturnType<typeof participants>): Promise<Result<RunCapacity>>;
}

export interface Snapshot {
  run: RunCapacity;
  workers: ReservedWorker[];
}

type Operation<T> = (snapshot: Snapshot, verify: VerifyLease) => Result<T> | Promise<Result<T>>;

export const CHANGED = { ok: false, reason: "worker reservation or run changed; reconcile before retrying" } as const;
export const UNSAFE = { ok: false, reason: "unverified worker reservations; preserve capacity" } as const;

export function currentRun(ctx: Run, current: RunCapacity, workers: readonly ReservedWorker[]): boolean {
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

export async function transaction<T>(ctx: ReservationContext, operation: Operation<T>, request?: ReservationRequest,
  bound?: WorkerReservation, access: ReservationAccess = "launch"): Promise<Result<T>> {
  const { projectDir, runner, repository, run, generation } = ctx;
  const target = request?.target ?? bound?.target;
  const scope = ctx.background && ctx.ordinary && target
    ? launchScope(repository, target, bound?.cwd, access) : undefined;
  const lease = ctx.background ? withCrewLease : withWorkspaceLease;
  const attempt = () => lease<T>(projectDir, runner, async (verifyLease) => {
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
      if (ctx.retireClaim) {
        const current = () => verify().ok && !!ctx.controlCurrent?.() && !!ctx.machineCurrent?.();
        if (!current() || !ctx.retireClaim(current)) return CHANGED;
      }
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
  }, scope);
  if (!ctx.ordinary || request) return attempt();
  const label = target ? target.spec + " " + target.id : run;
  return awaitAdmission("reservation update " + label, attempt, yieldWriter);
}
