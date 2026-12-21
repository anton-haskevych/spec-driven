import { observedMessage, type StoppedWorker } from "./worker-followup";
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
import { sameWorker, type StartingWorker } from "./worker-ownership";
import type { CapacityScope } from "./worker-authority";

type Assignment = Pick<ReservationContext, "repository" | "run" | "generation">;
type Target = ReservationRequest["target"];

export function workerTitle({ kind, spec, id }: Target) {
  return kind === "execute" ? launchTitle(spec, kind, id) : [spec, kind, id].join(" ");
}

export function canDispatch(repository: string, target: Target, cwd: string, except?: string) {
  const claims = readClaimDocuments(stateDirIn(repository, "claims"), CLAUDE_CODE_SOURCE);
  const phase = target.kind === "execute" ? target.id : prClaimId(target.id);
  return claims.ok && !claims.value.some(({ claim, record }) =>
    (claim.workspace === cwd || (claim.spec === target.spec && claim.phase.toLowerCase() === phase.toLowerCase()))
    && (!except || JSON.stringify(record) !== except));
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
  caps: Caps, target?: Target, self?: SessionRef, stopped: StoppedWorker[] = []): Result<RunCapacity> {
  return capacityFrom(scope, current, deps, caps, participants(scope, "ordinary"), target, self, stopped);
}

export function capacityFrom(scope: CapacityScope, current: Assignment, deps: CrewDeps, caps: Caps,
  records: ReturnType<typeof participants>, target?: Target, self?: SessionRef, stopped: StoppedWorker[] = []): Result<RunCapacity> {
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
  for (const entry of history) {
    if (entry.run !== run || local.some(row => receiptId(row) === entry.id && reservationOf(row).run === run
      && workerTitle(reservationOf(row).target) === entry.title)) continue;
    if (parseLaunchTitle(entry.title)?.sub === "execute") {
      if (jobs.value.some(job => job.id === entry.id && !endedJob(job))) available.workers--;
    } else available.babysitters--;
  }
  const jobsToCount = jobs.value.filter(job => {
    if (job.kind !== "interactive" || job.status !== "idle" || job.state || job.waitingFor || job.identityUnverified || job.id) return true;
    return records.claims.some(({ claim }) => sameSession(claim.ref, { source: CLAUDE_CODE_SOURCE, id: job.sessionId }))
      || launches.some(entry => entry.id === job.sessionId || job.sessionId.startsWith(entry.id + "-"));
  });
  const tally = executions(rows, launches, jobsToCount, repository, stopped, self, target);
  if (!tally.ok) return tally;
  return { ok: true, value: { repository, run, generation, capsAfterUnreservedWork: { ...available, workers: Math.max(0, available.workers) },
    ...tally.value, otherRepositoryReservations: foreign } };
}

function jobState(job: Agent) {
  if (job.state === "blocked" && job.emptyQueue) return "blocked, empty queue, resumption unresolved";
  return job.state ?? job.status ?? "unknown";
}

function reservationState(row: ReservedWorker, job?: Agent) {
  if (reservationOf(row).run.startsWith("independent/")) return "independent";
  if (job && !endedJob(job)) return jobState(job);
  if (row.state === "starting") return "starting";
  if (row.state === "outcome-unknown" && !row.session) return "dispatch unconfirmed";
  return "shutdown unverified";
}

function executions(rows: ReservedWorker[], launches: RecordedLaunch[], jobs: Agent[], repository: string,
  stopped: StoppedWorker[], self?: SessionRef, target?: Target) {
  const sources: string[] = [];
  const terminal: StartingWorker[] = [];
  const ended = new Set<string>();
  let otherMachineWorkers = 0;
  for (const row of rows) {
    const r = reservationOf(row);
    if (r.target.kind !== "execute") continue;
    const job = jobs.find(j => covered(j, [row]));
    const finished = "reservation" in row && job && terminalReceipt(row, job);
    if (finished && !r.endedLaunchKey) terminal.push(row);
    const verified = row.state === "owned" && stopped.some(handle => sameWorker(handle, row.handle)
      && observedMessage(row.handle) === handle.observedMessage);
    if (verified || (r.endedLaunchKey && job?.state !== "working") || (!target && finished)) {
      if (r.repository === repository) ended.add(r.launchKey);
      continue;
    }
    if (r.repository !== repository) otherMachineWorkers++;
    const state = reservationState(row, job);
    const at = job?.updatedAt ?? r.dispatchedAt;
    sources.push(`${r.source.runtime} ${workerTitle(r.target)} (${state}${at ? ", " + at : ""})`);
  }
  for (const job of jobs) {
    if (endedJob(job) || covered(job, rows) || (self?.source.runtime === "claude" && job.sessionId === self.id)) continue;
    const prior = launches.find(entry => entry.id === job.id && parseLaunchTitle(entry.title)?.sub === "execute");
    const parsed = parseLaunchTitle(job.name ?? "");
    const name = parsed?.sub === "execute" ? job.name : prior?.title;
    if (name) {
      otherMachineWorkers++;
      const at = job.updatedAt ?? prior?.at;
      sources.push(`claude ${name} (${jobState(job)}${at ? ", " + at : ""})`);
    } else if ((!parsed && /\bexecute\b/.test(job.name ?? "")) || (!job.name && job.kind === "background"))
      return { ok: false, reason: "Cannot identify a possible execution. Preserve reservations." } as const;
  }
  return { ok: true, value: { sources, ended, terminal, otherMachineWorkers } } as const;
}

export function terminalReceipt(row: StartingWorker, job: Agent) {
  const r = row.reservation;
  return !r.run.startsWith("independent/") && !!row.backgroundId && !!row.session
    && endedJob(job) && job.name === workerTitle(r.target) && covered(job, [row]);
}

function corroborated(launches: RecordedLaunch[], rows: ReservedWorker[], jobs: Agent[]) {
  const earlier = launches.filter(e => !e.id.startsWith("codex-") && !rows.some(r =>
    receiptId(r) === e.id && reservationOf(r).repository === e.repository && reservationOf(r).run === e.run));
  return !earlier.length || jobs.some(job => job.id && job.sessionId.startsWith(job.id + "-")
    && earlier.some(e => e.id === job.id && e.title === job.name));
}
