import { recheckOffers } from "./slot-recheck";
import { releaseEndedClaim } from "./claim-recovery";
import { currentReadings } from "./held-work";
import { describeHold, reservationHold } from "./holds";
import { tabGeneration } from "./worker-facts";
import { workerLiveness } from "./release-worker";
import { realpathSync } from "node:fs";
import { gitAt, gitCommonDir, runnerName } from "../core/git";
import type { Result } from "../core/result";
import { callerContext } from "../runtime/caller-context";
import { sameSession, sameSource } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { claudeSessionRef } from "../sessions/session-doc";
import { localEnrollment } from "./background-enrollment";
import type { CrewDeps } from "./deps";
import { machineIndex, prepareMachine, unavailable } from "./machine-index";
import { readReservations } from "./machine-participants";
import { reserveOrdinary } from "./ordinary-recovery";
import { MACHINE_WORKERS } from "./machine";
import { canDispatch } from "./ordinary-capacity";
import { removeWorker, updateBackground, type ReservationContext, type ReservationRequest } from "./reservations";
import { workerTitle, reservationOf, targetKey, type ReservedWorker } from "./reservations-document";
import type { StartingWorker } from "./worker-ownership";

export function independent(row: ReservedWorker): row is StartingWorker {
  return "reservation" in row && row.reservation.run.startsWith("independent/");
}

const caps = { workers: MACHINE_WORKERS, babysitters: 0 };
const held = { ok: false, reason: "Assignment held by another session or checkout." } as const;

function context(projectDir: string, deps: CrewDeps, identity: Pick<ReservationContext, "repository" | "run" | "generation">): ReservationContext {
  const { repository, run, generation } = identity;
  const directory = deps.machine!.directory(repository);
  const index = machineIndex(directory);
  const live = () => index && machineIndex(directory)?.revision === index.revision;
  return { projectDir, runner: deps.runner, background: true, ordinary: true, repository, run, generation,
    machineCurrent: () => !!live(),
    async refresh(verify) {
      if (!index || !index.repositories.includes(repository) || !live() || !verify().ok) return unavailable;
      return { ok: true, value: { repository, run, generation, capsAfterUnreservedWork: caps, otherMachineWorkers: 0 } };
    } };
}

function attempt(ctx: ReservationContext, row: StartingWorker, deps: CrewDeps) {
  let current = row;
  const cancel = async (controlCurrent = ctx.controlCurrent) => {
    const result = await removeWorker({ ...ctx, controlCurrent }, current, { kind: "withdrawn" });
    if (result.ok) recheckOffers(deps.machine!.directory(ctx.repository), { deps });
    return result;
  };
  const free = (cwd: string) => canDispatch(ctx.repository, current.reservation.target, cwd)
    && !!readReservations(ctx.repository)?.every(row => reservationOf(row).cwd !== cwd);
  return {
    cancel: async () => (await cancel()).ok,
    // The session that opens in this checkout reserves the phase itself when it claims it.
    withdrawFor: async (cwd: string) => (await cancel(() => free(cwd))).ok,
    async failedPlacement(reason: string) {
      const result = await cancel();
      return result.ok ? reason : reason + " · could not release the unstarted reservation: " + result.reason;
    },
    async bind(cwd: string, session?: SessionRef, backgroundId?: string) {
      if (current.state === "starting" && current.reservation.cwd === ctx.repository
        && !canDispatch(ctx.repository, current.reservation.target, cwd)) return held;
      const next: StartingWorker = { state: "outcome-unknown", reservation: { ...current.reservation, cwd }, ...(session && { session }), ...(backgroundId && { backgroundId }) };
      const result = await updateBackground(ctx, current, next);
      if (result.ok) current = next;
      return result;
    },
  };
}

type Attempt = ReturnType<typeof attempt>;

export function unplacedTab(row: ReservedWorker): row is StartingWorker {
  if (!independent(row) || row.state !== "starting" || row.session || row.backgroundId || row.inputDigest) return false;
  const r = row.reservation;
  return r.source.runtime === "claude" && r.target.kind === "execute" && r.run === "independent/" + r.generation
    && r.cwd === r.repository && !r.checkout && !r.launcher && !r.dispatchedAt;
}

export function releaseUnplacedTab(root: string, deps: CrewDeps, row: StartingWorker, current?: () => boolean) {
  const r = row.reservation;
  const ctx = context(root, deps, r);
  ctx.controlCurrent = () => (!current || current()) && canDispatch(r.repository, r.target, r.cwd);
  return removeWorker(ctx, row, { kind: "withdrawn" });
}

// A session that took its phase itself and ended. A taker keeps the claim, to see whose work it takes over.
export async function settleIndependent(projectDir: string, deps: CrewDeps, row: StartingWorker, scope: "claim too" | "reservation only"): Promise<Result<true>> {
  const ctx = context(projectDir, deps, row.reservation);
  ctx.controlCurrent = () => workerLiveness(deps, { worker: row, codex: [] }).kind === "ended";
  let refused: string | undefined;
  if (scope === "claim too") ctx.retireClaim = current => {
    const released = releaseEndedClaim(gitAt(projectDir, deps.runner), row, current);
    refused = released.kind === "refused" ? released.reason : undefined;
    return !refused;
  };
  const removed = await removeWorker(ctx, row, { kind: "withdrawn" });
  return removed.ok ? { ok: true, value: true } : refused ? { ok: false, reason: refused } : removed;
}

export async function startIndependent(projectDir: string, deps: CrewDeps, spec: string, id: string,
  taking: boolean): Promise<Result<Attempt | undefined>> {
  const own = claudeSessionRef(deps.env);
  const git = gitAt(projectDir, deps.runner);
  const common = gitCommonDir(git);
  if (!common.ok || !own || !deps.machine) return unavailable;
  const repository = realpathSync.native(common.value);
  let rows = readReservations(repository);
  if (!rows) return unavailable;
  const target = { kind: "execute", spec, id } as const;
  let match = rows.find(row => targetKey(reservationOf(row).target) === targetKey(target));
  if (match && independent(match) && match.session && !sameSession(match.session, own)
    && workerLiveness(deps, { worker: match, codex: [] }).kind === "ended" && (await settleIndependent(projectDir, deps, match, "reservation only")).ok) {
    rows = rows.filter(row => row !== match);
    match = undefined;
  }
  if (match && !taking && !callerContext()?.crew && unplacedTab(match)) {
    const runner = runnerName(git);
    const r = match.reservation;
    if (!runner.ok || r.user !== runner.value || r.machine !== deps.machine.host || !sameSource(own.source, r.source)) return held;
    const released = await releaseUnplacedTab(projectDir, deps, match);
    if (!released.ok) return released;
  } else if (match) {
    const held = { ok: false, reason: describeHold(reservationHold(match, [], currentReadings(deps, repository))) } as const;
    if (!taking || reservationOf(match).endedLaunchKey || reservationOf(match).cwd !== projectDir) return held;
    if ("handle" in match) return callerContext()?.crew && sameSession(match.handle.session, own) ? { ok: true, value: undefined } : held;
    if (match.session) return sameSession(match.session, own) ? { ok: true, value: undefined } : held;
    if (!match.backgroundId || own.source.runtime !== "claude" || !own.id.startsWith(match.backgroundId)) return held;
    const job = currentReadings(deps, repository).claude.of(match.backgroundId);
    if (job.sessionId !== own.id || job.cwd !== projectDir || job.title !== workerTitle(target)) return held;
    const ctx = context(projectDir, deps, match.reservation);
    const bound = await attempt(ctx, match, deps).bind(projectDir, own, match.backgroundId);
    return bound.ok ? { ok: true, value: undefined } : bound;
  }
  if (callerContext()?.crew || (taking && rows.some(row => reservationOf(row).cwd === projectDir))) return held;
  return reserveIndependent(projectDir, repository, deps, own, target, taking);
}

async function reserveIndependent(projectDir: string, repository: string, deps: CrewDeps, session: SessionRef,
  target: ReservationRequest["target"], taking: boolean): Promise<Result<Attempt>> {
  const { host: machine, directory } = deps.machine!;
  const root = directory(repository);
  const runner = runnerName(gitAt(projectDir, deps.runner));
  if (!runner.ok) return runner;
  const generation = taking ? crypto.randomUUID() : tabGeneration(deps.now());
  const identity = { repository, run: "independent/" + generation, generation, owner: { session, machine } };
  const enrollment = localEnrollment(root, identity, deps);
  const index = prepareMachine(root, repository, deps.runner, enrollment);
  if (!index)
    return { ok: false, reason: enrollment.problem ?? unavailable.reason };
  const ctx = context(projectDir, deps, identity);
  const revision = callerContext()?.revision ?? "sha256:" + Bun.CryptoHasher.hash("sha256", generation, "hex");
  const row = await reserveOrdinary(index, ctx, { target, machine, user: runner.value, source: session.source,
    revision, cwd: taking ? projectDir : repository }, deps, caps, taking ? session : undefined);
  if (!row.ok) return row;
  const value = attempt(ctx, row.value, deps);
  const bound = taking ? await value.bind(projectDir, session) : undefined;
  if (bound && !bound.ok) {
    await value.cancel();
    return bound;
  }
  return { ok: true, value };
}

export async function releaseIndependent(projectDir: string, deps: CrewDeps, spec: string, phases: string[]) {
  const own = claudeSessionRef(deps.env);
  const common = gitCommonDir(gitAt(projectDir, deps.runner));
  if (!common.ok || !own) return false;
  const rows = readReservations(realpathSync.native(common.value));
  if (!rows) return false;
  for (const row of rows.filter(independent)) {
    const r = row.reservation;
    if (r.target.spec !== spec || !phases.includes(r.target.id) || !row.session || !sameSession(row.session, own)) continue;
    const ctx = context(projectDir, deps, r);
    ctx.controlCurrent = () => canDispatch(r.repository, r.target, projectDir);
    if (r.cwd !== projectDir || !await attempt(ctx, row, deps).cancel()) return false;
  }
  return true;
}
