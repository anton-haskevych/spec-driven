import { readClaimDocuments } from "../claims/read-documents";
import { stateDirIn } from "../core/git";
import { prClaimId } from "../claims/pr-claim";
import type { Result } from "../core/result";
import { parseLaunchTitle } from "../launch/title";
import { sessionHost } from "../runtime/crew-host";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { endedJob, type Agent } from "../sessions/agents";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { CrewDeps } from "./deps";
import { participants, type RecordedLaunch } from "./machine-participants";
import { receiptId, reservationOf, targetKey, workerTitle, type ReservedWorker } from "./reservations-document";
import { describeLiveness, livenessOf, type Liveness } from "../runtime/liveness";
import { closedLaunches, readWorkers } from "./gather-liveness";
import { describeHold, launchRowOf, reservationHold, rowHolds } from "./holds";
import { jobFacts, reservationFacts, type CodexReading, type WorkerReadings } from "./worker-facts";
import type { ReservationContext, ReservationRequest, RunCapacity } from "./reservations";
import type { Caps } from "./run-state";
import type { StartingWorker } from "./worker-ownership";
import type { CapacityScope } from "./worker-authority";

type Assignment = Pick<ReservationContext, "repository" | "run" | "generation">;
type Target = ReservationRequest["target"];

export function canDispatch(repository: string, target: Target, cwd: string, except?: string) {
  const claims = readClaimDocuments(stateDirIn(repository, "claims"), CLAUDE_CODE_SOURCE);
  const phase = target.kind === "execute" ? target.id : prClaimId(target.id);
  return claims.ok && !claims.value.some(({ claim, record }) =>
    (claim.workspace === cwd || (claim.spec === target.spec && claim.phase.toLowerCase() === phase.toLowerCase()))
    && (!except || JSON.stringify(record) !== except));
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

export type Capacity = Result<RunCapacity> & { heldByRow?: true };

export function ordinaryCapacity(scope: CapacityScope, current: Assignment, deps: CrewDeps,
  caps: Caps, target?: Target, self?: SessionRef, codex: readonly CodexReading[] = []): Capacity {
  return capacityFrom(scope, current, deps, caps, participants(scope, "ordinary"), target, self, codex);
}

export function capacityFrom(scope: CapacityScope, current: Assignment, deps: CrewDeps, caps: Caps,
  records: ReturnType<typeof participants>, target?: Target, self?: SessionRef, codex: readonly CodexReading[] = []): Capacity {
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
    return { ok: false, reason: "Earlier Claude launches cannot be matched to the participating home. Preserve reservations. Next: run any crew command from a Claude session in this project, which confirms its home." };
  const readings = readWorkers(deps, repository, scope.epoch ? scope.claudeHome : undefined, codex);
  const holding = rowHolds(history, local, readings, closedLaunches(repository));
  if (target) {
    const phase = target.kind === "execute" ? target.id : prClaimId(target.id);
    const claimed = records.claims.find(({ claim, repository: repo }) => repo === repository && claim.spec === target.spec && claim.phase === phase);
    if (!self && claimed) return { ok: false, reason: `${workerTitle(target)} is claimed by session ${claimed.claim.ref.id} in ${claimed.claim.workspace}. Check its owner.` };
    // Ended or not: two launches never share a reservation, and close-out clears it.
    const reserved = local.find(row => targetKey(reservationOf(row).target) === targetKey(target));
    if (reserved) return { ok: false, reason: describeHold(reservationHold(reserved, launches, readings)), heldByRow: true };
    const held = holding.find(hold => targetKey(hold.target) === targetKey(target));
    if (held) return { ok: false, reason: describeHold(held), heldByRow: true };
  }
  const available = { ...caps };
  for (const hold of holding) if (hold.run === run) available[hold.target.kind === "execute" ? "workers" : "babysitters"]--;
  const jobsToCount = jobs.value.filter(job => {
    if (job.kind !== "interactive" || job.status !== "idle" || job.state || job.waitingFor || job.identityUnverified || job.id) return true;
    return records.claims.some(({ claim }) => sameSession(claim.ref, { source: CLAUDE_CODE_SOURCE, id: job.sessionId }))
      || launches.some(entry => entry.id === job.sessionId || job.sessionId.startsWith(entry.id + "-"));
  });
  const tally = executions({ rows, launches, jobs: jobsToCount, repository, readings, self, target });
  if (!tally.ok) return tally;
  return { ok: true, value: { repository, run, generation, capsAfterUnreservedWork: { workers: Math.max(0, available.workers), babysitters: Math.max(0, available.babysitters) },
    ...tally.value, otherRepositoryReservations: foreign } };
}

function jobState(job: Agent) {
  if (job.state === "blocked" && job.emptyQueue) return "blocked, empty queue, resumption unresolved";
  return job.state ?? job.status ?? "unknown";
}

function reservationState(row: ReservedWorker, liveness: Liveness, job?: Agent) {
  if (liveness.kind === "ended") return describeLiveness(liveness) + ", launch not marked ended yet";
  if (reservationOf(row).run.startsWith("independent/")) return "independent";
  if (job && !endedJob(job)) return jobState(job);
  if (row.state === "starting") return "starting";
  if (row.state === "outcome-unknown" && !row.session) return "dispatch unconfirmed";
  return "shutdown unverified";
}

// A Claude worker can be resumed by hand. Its launch is marked first, so it cannot come back into a slot that was reused.
function needsMark(row: ReservedWorker): row is StartingWorker {
  const r = reservationOf(row);
  return "reservation" in row && r.source.runtime === "claude" && !r.run.startsWith("independent/") && !r.endedLaunchKey;
}

// `claude agents` and the job files are two reads. A job only the first one shows cannot be judged.
function endedListedJob(job: Agent, readings: WorkerReadings) {
  const facts = jobFacts(readings, job.id ?? job.sessionId);
  if (facts.runtime === "claude" && facts.job === "none" && facts.process === "none") return endedJob(job);
  return livenessOf(facts).kind === "ended";
}

interface Tally {
  rows: ReservedWorker[];
  launches: RecordedLaunch[];
  jobs: Agent[];
  repository: string;
  readings: WorkerReadings;
  self?: SessionRef;
  target?: Target;
}

function executions({ rows, launches, jobs, repository, readings, self, target }: Tally) {
  const sources: string[] = [];
  const terminal: StartingWorker[] = [];
  const ended = new Set<string>();
  let otherMachineWorkers = 0;
  for (const row of rows) {
    const r = reservationOf(row);
    if (r.target.kind !== "execute") continue;
    const liveness = livenessOf(reservationFacts(readings, row, launchRowOf(row, launches)?.at));
    if (liveness.kind === "ended") {
      const unmarked = !!target && needsMark(row);
      if (unmarked) terminal.push(row);
      else {
        if (r.repository === repository) ended.add(r.launchKey);
        continue;
      }
    }
    if (r.repository !== repository) otherMachineWorkers++;
    const job = jobs.find(j => covered(j, [row]));
    const at = job?.updatedAt ?? r.dispatchedAt;
    sources.push(`${r.source.runtime} ${workerTitle(r.target)} (${reservationState(row, liveness, job)}${at ? ", " + at : ""})`);
  }
  for (const job of jobs) {
    if (endedListedJob(job, readings) || covered(job, rows) || (self?.source.runtime === "claude" && job.sessionId === self.id)) continue;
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

function corroborated(launches: RecordedLaunch[], rows: ReservedWorker[], jobs: Agent[]) {
  const earlier = launches.filter(e => !e.id.startsWith("codex-") && !rows.some(r =>
    receiptId(r) === e.id && reservationOf(r).repository === e.repository && reservationOf(r).run === e.run));
  return !earlier.length || jobs.some(job => job.id && job.sessionId.startsWith(job.id + "-")
    && earlier.some(e => e.id === job.id && e.title === job.name));
}
