import { readClaimDocuments } from "../claims/read-documents";
import { stateDirIn } from "../core/git";
import { prClaimId } from "../claims/pr-claim";
import type { Result } from "../core/result";
import { parseLaunchTitle } from "../launch/title";
import { callerContext } from "../runtime/caller-context";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import type { HostReading } from "../runtime/worker-host";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { CrewDeps } from "./deps";
import { participants, type RecordedLaunch } from "./machine-participants";
import { receiptId, reservationOf, targetKey, workerTitle, type ReservedWorker } from "./reservations-document";
import { describeLiveness, livenessOf, type Liveness } from "../runtime/liveness";
import { closedLaunches, readWorkers } from "./gather-liveness";
import { describeHold, launchRowOf, reservationHold, rowHolds } from "./holds";
import { describeNeed, needOf } from "./watched-workers";
import { readingOf, reservationFacts, type CodexReading, type WorkerReadings } from "./worker-facts";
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

function covered(job: HostReading, workers: ReservedWorker[]) {
  return workers.some(row => reservationOf(row).source.runtime === "claude" && reservationOf(row).target.kind === "execute"
    && (receiptId(row) === job.id || ("session" in row && !!job.sessionId && row.session?.id === job.sessionId)));
}

export type Capacity = Result<RunCapacity> & { heldByRow?: true };

export function ordinaryCapacity(scope: CapacityScope, current: Assignment, deps: CrewDeps,
  caps: Caps, target?: Target, self?: SessionRef, codex: readonly CodexReading[] = []): Capacity {
  return capacityFrom(scope, current, deps, caps, participants(scope, "ordinary"), target, self, codex);
}

export function capacityFrom(scope: CapacityScope, current: Assignment, deps: CrewDeps, caps: Caps,
  records: ReturnType<typeof participants>, target?: Target, self?: SessionRef, codex: readonly CodexReading[] = []): Capacity {
  if (!records) return { ok: false, reason: "Unable to verify crew records. Preserve assignments." };
  const { repository, run, generation } = current;
  const local = records.workers.get(repository);
  if (!local) return { ok: false, reason: "Missing machine membership." };
  const rows = [...records.workers.values()].flat();
  const foreign = rows.map(reservationOf).filter(r => r.repository !== repository);
  const launches = [...records.launches.values()];
  const history = launches.filter(entry => entry.repository === repository);
  const readings = readWorkers(deps, repository, scope.epoch ? scope.claudeHome : undefined, codex);
  const { listed, incomplete } = readings.claude;
  if (incomplete) return { ok: false, reason: "Cannot read every Claude session on this computer: " + incomplete + ". Preserve reservations." };
  if (!target && callerContext() && !scope.epoch && !corroborated(launches, rows, listed))
    return { ok: false, reason: "Earlier Claude launches cannot be matched to the participating home. Preserve reservations. Next: run any crew command from a Claude session in this project, which confirms its home." };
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
  // A tab that finished its turn counts only while a claim or a launch names it.
  const jobs = listed.filter(({ id, sessionId, tab, facts }) => !tab || facts.runtime !== "claude" || facts.process !== "idle"
    || records.claims.some(({ claim }) => sameSession(claim.ref, { source: CLAUDE_CODE_SOURCE, id: sessionId ?? "" }))
    || launches.some(entry => entry.id === sessionId || entry.id === id));
  const tally = executions({ rows, launches, jobs, repository, readings, self, target });
  return { ok: true, value: { repository, run, generation, capsAfterUnreservedWork: { workers: Math.max(0, available.workers), babysitters: Math.max(0, available.babysitters) },
    ...tally, otherRepositoryReservations: foreign } };
}

function reservationState(row: ReservedWorker, liveness: Liveness, reading: HostReading | undefined) {
  if (liveness.kind === "ended") return describeLiveness(liveness) + ", launch not marked ended yet";
  if (reservationOf(row).run.startsWith("independent/")) return "independent";
  if (liveness.kind === "running" && reading) return describeNeed(needOf({ ...reading, liveness }));
  if (row.state === "starting") return "starting";
  if (row.state === "outcome-unknown" && !row.session) return "dispatch unconfirmed";
  return "shutdown unverified";
}

// A Claude worker can be resumed by hand. Its launch is marked first, so it cannot come back into a slot that was reused.
function needsMark(row: ReservedWorker): row is StartingWorker {
  const r = reservationOf(row);
  return "reservation" in row && r.source.runtime === "claude" && !r.run.startsWith("independent/") && !r.endedLaunchKey;
}

interface Tally {
  rows: ReservedWorker[];
  launches: RecordedLaunch[];
  jobs: readonly HostReading[];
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
    const id = receiptId(row) ?? ("session" in row ? row.session?.id : undefined);
    const reading = id ? readingOf(readings, id) : undefined;
    const at = reading?.changedAt ?? r.dispatchedAt;
    sources.push(`${r.source.runtime} ${workerTitle(r.target)} (${reservationState(row, liveness, reading)}${at ? ", " + at : ""})`);
  }
  for (const job of jobs) {
    const liveness = livenessOf(job.facts);
    if (liveness.kind === "ended" || covered(job, rows) || (self?.source.runtime === "claude" && job.sessionId === self.id)) continue;
    const prior = launches.find(entry => entry.id === job.id && parseLaunchTitle(entry.title)?.sub === "execute");
    const parsed = parseLaunchTitle(job.title ?? "");
    // One whose name says nothing may be anybody's execution, so it takes a slot and nothing more.
    const unnamed = job.title ? !parsed && /\bexecute\b/.test(job.title) : !job.tab;
    const name = parsed?.sub === "execute" ? job.title : prior?.title ?? (unnamed ? job.title ?? "job " + job.id : undefined);
    if (!name) continue;
    otherMachineWorkers++;
    const at = job.changedAt ?? prior?.at;
    sources.push(`claude ${name} (${describeNeed(needOf({ ...job, liveness }))}${at ? ", " + at : ""})`);
  }
  return { sources, ended, terminal, otherMachineWorkers };
}

function corroborated(launches: RecordedLaunch[], rows: ReservedWorker[], jobs: readonly HostReading[]) {
  const earlier = launches.filter(e => !e.id.startsWith("codex-") && !rows.some(r =>
    receiptId(r) === e.id && reservationOf(r).repository === e.repository && reservationOf(r).run === e.run));
  return !earlier.length || jobs.some(job => job.sessionId && earlier.some(e => e.id === job.id && e.title === job.title));
}
