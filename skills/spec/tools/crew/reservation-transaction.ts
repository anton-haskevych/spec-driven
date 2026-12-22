import { awaitAdmission, yieldWriter } from "../workspaces/admission";
import type { participants } from "./machine-participants";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { acquireClaimLock, readIfPresent } from "../claims/atomic-file";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { writerInstance } from "../core/writer-instance";
import { launchScope, type ReservationAccess } from "./pickup-scope";
import { carryReservations } from "./reservation-instance";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { withCrewLease, withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import { writeReleased, type LaunchReleased } from "./launch-released";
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
  controlCurrent?(): boolean;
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

// Why a worker leaves the document. Only the close of a crew launch refuses its worker from then on.
export type Removal = { kind: "released"; fact(): LaunchReleased } | { kind: "withdrawn" };

type Outcome<T> = { ok: true; value: T; removal?: Removal } | { ok: false; reason: string };
type Operation<T> = (snapshot: Snapshot, verify: VerifyLease) => Outcome<T> | Promise<Outcome<T>>;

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

// The fact is permanent, so everything that can still refuse comes before it, the file's own lock included.
function commit(file: string, text: string | undefined, workers: ReservedWorker[], repository: string, fact?: LaunchReleased): boolean {
  const next = workers.length ? JSON.stringify({ schemaVersion: 1, workers }) : undefined;
  if (next === text) return true;
  if (next !== undefined && !reservationDocument(next, repository)) return false;
  const carry = carryReservations(file, repository, text, workers);
  const lock = acquireClaimLock(file, text);
  if (!lock) return false;
  try {
    if (!lock.current() || readIfPresent(file) !== text) return false;
    if (fact) writeReleased(repository, fact);
    if (!lock.change(next)) return false;
  } finally { lock.release(); }
  return next === undefined || !carry || carry(next);
}

const launchKeys = (workers: readonly ReservedWorker[]) => workers.map(row => reservationOf(row).launchKey);

function removalStated(before: readonly string[], workers: readonly ReservedWorker[], removal?: Removal): boolean {
  const kept = new Set(launchKeys(workers));
  return before.filter(key => !kept.has(key)).length === (removal ? 1 : 0);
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
      const before = launchKeys(workers);
      const result = await operation({ run: current.value, workers }, verify);
      if (!result.ok) return result;
      if (!removalStated(before, workers, result.removal)) return UNSAFE;
      if (ctx.retireClaim) {
        const current = () => verify().ok && !!ctx.controlCurrent?.() && !!ctx.machineCurrent?.();
        if (!current() || !ctx.retireClaim(current)) return CHANGED;
      }
      const fact = result.removal?.kind === "released" ? result.removal.fact() : undefined;
      if (ctx.controlCurrent && !ctx.controlCurrent()) return CHANGED;
      const held = verify();
      if (!held.ok) return held;
      if (ctx.machineCurrent && !ctx.machineCurrent()) return CHANGED;
      if (!verify().ok) return CHANGED;
      if (workers.length && text === undefined) mkdirSync(dir, { recursive: true });
      return commit(file, text, workers, repository, fact) ? { ok: true, value: result.value } : CHANGED;
    } catch {
      return UNSAFE;
    }
  }, scope);
  if (!ctx.ordinary || request) return attempt();
  const label = target ? target.spec + " " + target.id : run;
  return awaitAdmission("reservation update " + label, attempt, yieldWriter);
}
