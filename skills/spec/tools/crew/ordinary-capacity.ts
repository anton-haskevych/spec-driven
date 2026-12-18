import { readClaimDocuments } from "../claims/read-documents";
import { stateDirIn } from "../core/git";
import { prClaimId } from "../claims/pr-claim";
import type { Result } from "../core/result";
import { launchTitle, parseLaunchTitle } from "../launch/title";
import { crewId, sessionHost } from "../runtime/crew-host";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { endedJob, type Agent } from "../sessions/agents";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { CrewDeps } from "./deps";
import { participants, type RecordedLaunch } from "./machine-participants";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import type { ReservationContext, ReservationRequest, RunCapacity } from "./reservations";
import type { Caps } from "./run-state";
import { sameWorker, type WorkerHandle } from "./worker-ownership";
import type { CapacityScope } from "./worker-authority";

type Assignment = Pick<ReservationContext, "repository" | "run" | "generation">;
type Target = ReservationRequest["target"];

export function workerTitle({ kind, spec, id }: Target) {
  return kind === "execute" ? launchTitle(spec, kind, id) : [spec, kind, id].join(" ");
}

export function canDispatch(repository: string, target: Target, cwd: string) {
  const claims = readClaimDocuments(stateDirIn(repository, "claims"), CLAUDE_CODE_SOURCE);
  const phase = target.kind === "execute" ? target.id : prClaimId(target.id);
  return claims.ok && !claims.value.some(({ claim }) => claim.workspace === cwd
    || (claim.spec === target.spec && claim.phase.toLowerCase() === phase.toLowerCase()));
}

export function receiptId(row: ReservedWorker) {
  return "handle" in row ? crewId(row.handle.session) : row.backgroundId;
}

function covered(job: Agent, workers: ReservedWorker[]) {
  return workers.some(row => {
    const r = reservationOf(row);
    if (r.source.runtime !== "claude" || r.cwd !== job.cwd || "handle" in row) return false;
    if (r.target.kind !== "execute") return false;
    return !!row.session && sameSession(row.session, { source: CLAUDE_CODE_SOURCE, id: job.sessionId })
      && (!row.backgroundId || row.backgroundId === job.id);
  });
}

export function ordinaryCapacity(scope: CapacityScope, current: Assignment, deps: CrewDeps,
  caps: Caps, target?: Target, self?: SessionRef, stopped: WorkerHandle[] = []): Result<RunCapacity> {
  return capacityFrom(scope, current, deps, caps, participants(scope, "ordinary"), target, self, stopped);
}

export function capacityFrom(scope: CapacityScope, current: Assignment, deps: CrewDeps, caps: Caps,
  records: ReturnType<typeof participants>, target?: Target, self?: SessionRef, stopped: WorkerHandle[] = []): Result<RunCapacity> {
  if (!records) return { ok: false, reason: "Unable to verify crew records. Preserve assignments." };
  const jobs = deps.machine?.inventory?.(scope.claudeHome) ?? deps.agents();
  if (!jobs.ok) return jobs;
  const { repository, run, generation } = current;
  const local = records.workers.get(repository);
  if (!local) return { ok: false, reason: "Missing machine membership." };
  const rows = [...records.workers.values()].flat();
  const foreign = rows.map(reservationOf).filter(r => r.repository !== repository);
  const launches = [...records.launches.values()];
  const history = launches.filter(entry => entry.repository === repository);
  if (!target && sessionHost() && deps.machine?.inventory && !scope.epoch && !corroborated(launches, rows, jobs.value))
    return { ok: false, reason: "Earlier Claude launches cannot be matched to the participating home. Preserve reservations." };
  if (target) {
    const phase = target.kind === "execute" ? target.id : prClaimId(target.id);
    const claimed = records.claims.some(({ claim, repository: repo }) => repo === repository && claim.spec === target.spec && claim.phase === phase);
    if (!self && claimed) return { ok: false, reason: "Target has an existing claim. Check its owner." };
    if (history.some(entry => entry.title === workerTitle(target)))
      return { ok: false, reason: "worker target already reserved by a launch" };
  }
  const available = { ...caps };
  const ended = new Set(local.filter(row => executionEnded(row, jobs.value, stopped)).map(row => reservationOf(row).launchKey));
  for (const entry of history) {
    if (entry.run !== run || local.some(row => receiptId(row) === entry.id && reservationOf(row).run === run
      && workerTitle(reservationOf(row).target) === entry.title)) continue;
    if (parseLaunchTitle(entry.title)?.sub === "execute") {
      if (jobs.value.some(job => job.id === entry.id && !endedJob(job))) available.workers--;
    } else available.babysitters--;
  }
  let otherMachineWorkers = rows.filter(row => reservationOf(row).repository !== repository
    && reservationOf(row).target.kind === "execute" && !executionEnded(row, jobs.value, stopped)).length;
  for (const job of jobs.value) {
    if (endedJob(job)) continue;
    if (self?.source.runtime === "claude" && job.sessionId === self.id) continue;
    if (covered(job, rows)) continue;
    const parsed = parseLaunchTitle(job.name ?? "");
    const priorExecution = job.id && launches.some(entry => entry.id === job.id
      && parseLaunchTitle(entry.title)?.sub === "execute");
    if (parsed?.sub === "execute" || priorExecution) otherMachineWorkers++;
    else if ((!parsed && /\bexecute\b/.test(job.name ?? "")) || (!job.name && job.kind === "background"))
      return { ok: false, reason: "Cannot identify a possible execution. Preserve reservations." };
  }
  return { ok: true, value: { repository, run, generation, capsAfterUnreservedWork: { ...available, workers: Math.max(0, available.workers) },
    ended, otherMachineWorkers, otherRepositoryReservations: foreign } };
}

function executionEnded(row: ReservedWorker, jobs: Agent[], stopped: WorkerHandle[]) {
  const r = reservationOf(row);
  if (r.target.kind !== "execute" || r.run.startsWith("independent/")) return false;
  if ("handle" in row) return row.state === "owned" && stopped.some(handle => sameWorker(handle, row.handle));
  return !!row.backgroundId && !!row.session && jobs.some(job =>
    endedJob(job) && job.name === workerTitle(r.target) && covered(job, [row]));
}

function corroborated(launches: RecordedLaunch[], rows: ReservedWorker[], jobs: Agent[]) {
  const earlier = launches.filter(e => !e.id.startsWith("codex-") && !rows.some(r =>
    receiptId(r) === e.id && reservationOf(r).repository === e.repository && reservationOf(r).run === e.run));
  return !earlier.length || jobs.some(job => job.id && job.sessionId.startsWith(job.id + "-")
    && earlier.some(e => e.id === job.id && e.title === job.name));
}
