import type { Claim } from "../claims/store";
import { isDeepStrictEqual } from "node:util";
import type { ClaimFact, CodexFacts, JobFact, ProcessFact, WorkerFacts } from "../runtime/liveness";
import type { ClaudeProcess, ClaudeWorkers, CodexRef } from "../runtime/worker-readings";
import { sameHost } from "../sessions/session-doc";
import type { RecordedLaunch } from "./machine-participants";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import type { WorkerHandle } from "./worker-ownership";

const JUST_SENT_MS = 2 * 60_000;
const TAB_OPENS_MS = 10 * 60_000;
const INDEPENDENT = "independent/";
const CODEX_ID = "codex-";

export interface CodexReading {
  ref: CodexRef;
  facts: CodexFacts;
  // The follow-up message this reading had seen. Null when that could not be read.
  observedMessage?: string | null;
}

// Everything read for one decision. Which worker a record belongs to is settled here, never by a reader.
export interface WorkerReadings {
  claude: ClaudeWorkers;
  codex: readonly CodexReading[];
  messageNow(handle: WorkerHandle): string | null | undefined;
  claimNow(row: ReservedWorker): ClaimFact;
  // Whether this Claude worker still holds any claim of the project.
  holdsClaim(worker: string): boolean;
  now: Date;
  host: string;
}

export function codexThread(id: string): string | undefined {
  return id.startsWith(CODEX_ID) ? id.slice(CODEX_ID.length) : undefined;
}

// A tab is reserved before its terminal opens it, and it never gets a row. The time is in its generation (UUIDv7).
// A session that took its phase itself was already running, and its generation has no time.
export const tabGeneration = (now: Date) => Bun.randomUUIDv7("hex", now);

function opening(run: string, now: Date): boolean {
  const generation = run.slice(INDEPENDENT.length);
  return generation[14] === "7" && now.getTime() - parseInt(generation.slice(0, 13).replace("-", ""), 16) < TAB_OPENS_MS;
}

// An unreadable or future time counts as recent: it can only make a worker hold.
function recent(at: string | undefined, now: Date): boolean {
  return !(now.getTime() - Date.parse(at ?? "") >= JUST_SENT_MS);
}

export const settledLongEnough = (at: string | undefined, now: Date) => !recent(at, now);

// A background job's id is the first part of its session id, and its process names it as well.
const shortId = (id: string) => id.split("-")[0] ?? id;

function belongsTo(worker: string, process: ClaudeProcess): boolean {
  return process.jobId === worker || shortId(process.sessionId) === worker;
}

function processFact(workers: ClaudeWorkers, own: readonly ClaudeProcess[]): ProcessFact {
  const states = own.map(process => process.state);
  if (states.includes("live")) return "live";
  const unread = states.find(state => typeof state === "object");
  if (unread) return unread;
  if (workers.processesUnread) return { unread: workers.processesUnread };
  // Only a complete list can tell that an idle worker has ended.
  return states.includes("idle") ? "idle" : states[0] ?? "none";
}

function jobFact({ jobs, jobsUnread }: ClaudeWorkers, id: string): JobFact {
  const job = jobs.get(id);
  if (!job) return jobsUnread ? { unread: jobsUnread } : "none";
  if ("unread" in job) return job;
  return job.settled ? "settled" : job.asking ? "asking" : "open";
}

function claudeFacts(readings: WorkerReadings, worker: string, justSent: boolean, claim?: ClaimFact, followed = false): WorkerFacts {
  const { claude, now } = readings;
  const id = shortId(worker);
  const own = claude.processes.filter(process => belongsTo(id, process));
  const process = processFact(claude, own.filter(entry => !entry.parkedJobId));
  const parked = own.find(entry => entry.parkedJobId)?.parkedJobId;
  // The conversation went on as that job, so the job answers for it.
  if (process !== "live" && process !== "idle" && parked && !followed) return claudeFacts(readings, parked, justSent, claim, true);
  const job = claude.jobs.get(id);
  const changed = !!job && "sessionId" in job && !job.settled && recent(job.updatedAt, now);
  return { runtime: "claude", job: jobFact(claude, id), process, justSent: justSent || changed, ...(claim && { claim }),
    ...(job && "sessionId" in job && job.inFlight && { inFlight: true }) };
}

export interface WorkerDetails {
  sessionId?: string;
  cwd?: string;
  // A dialog that only a person can answer.
  waitingFor?: string;
  // It stopped at the end of a turn and nothing it started can wake it.
  turnEnded?: true;
}

export function workerDetails({ claude, codex, now }: WorkerReadings, worker: string): WorkerDetails {
  const thread = codexThread(worker);
  if (thread !== undefined) {
    const reading = codex.find(({ ref }) => ref.thread === thread);
    const facts = reading?.facts;
    return { sessionId: thread, ...(reading?.ref.handle && { cwd: reading.ref.handle.reservation.cwd }),
      ...(facts?.turn === "running" && facts.waitingFor && { waitingFor: facts.waitingFor }) };
  }
  const id = shortId(worker);
  const own = claude.processes.filter(process => belongsTo(id, process) && !process.parkedJobId);
  const process = processFact(claude, own);
  const read = claude.jobs.get(id);
  const job = read && "sessionId" in read ? read : undefined;
  const waitingFor = own.find(({ state, waitingFor }) => state === "live" && waitingFor)?.waitingFor;
  const stopped = process === "idle" && !!job && !job.inFlight && (job.asking || job.settled || !recent(job.updatedAt, now));
  return { ...(job && { sessionId: job.sessionId }), ...(job?.cwd && { cwd: job.cwd }),
    ...(waitingFor && { waitingFor }), ...(stopped && { turnEnded: true as const }) };
}

const unreadCodex = (unread: string): CodexFacts => ({ runtime: "codex", turn: { unread } });

function handleFacts({ codex, messageNow }: WorkerReadings, handle: WorkerHandle): CodexFacts {
  const reading = codex.find(({ ref }) => ref.handle?.reservation.launchKey === handle.reservation.launchKey);
  if (!reading) return unreadCodex("the Codex worker was not read");
  // A message sent since the reading may have woken the worker.
  const seen = messageNow(handle);
  const same = isDeepStrictEqual(reading.ref.handle, handle) && seen !== null && seen === reading.observedMessage;
  return same ? reading.facts : unreadCodex("the Codex worker changed since it was read");
}

// `rowAt` is the time on this worker's launch row, which is written after the send.
export function reservationFacts(readings: WorkerReadings, row: ReservedWorker, rowAt?: string): WorkerFacts {
  const { machine, source, run } = reservationOf(row);
  if (!sameHost(machine, readings.host)) return { runtime: "other-machine" };
  if ("handle" in row) return handleFacts(readings, row.handle);
  const id = row.session?.id ?? row.backgroundId;
  if (!id) return { runtime: "not-started" };
  if (source.runtime === "codex") return unreadCodex("its Codex start was never confirmed");
  return claudeFacts(readings, id, run.startsWith(INDEPENDENT) ? opening(run, readings.now) : recent(rowAt, readings.now), readings.claimNow(row));
}

export function launchFacts(readings: WorkerReadings, { id, at }: Pick<RecordedLaunch, "id" | "at">): WorkerFacts {
  const thread = codexThread(id);
  if (thread === undefined) return claudeFacts(readings, id, recent(at, readings.now), readings.holdsClaim(shortId(id)) ? "held" : undefined);
  return readings.codex.find(({ ref }) => !ref.handle && ref.thread === thread)?.facts
    ?? unreadCodex("the Codex thread was not read");
}

export function claimFacts(readings: WorkerReadings, { claim, status }: { claim: Pick<Claim, "sessionId">; status: string }): WorkerFacts {
  if (status === "remote") return { runtime: "other-machine" };
  const thread = codexThread(claim.sessionId);
  if (thread === undefined) return claudeFacts(readings, claim.sessionId, false, "held");
  const reading = readings.codex.find(({ ref }) => ref.thread === thread);
  if (!reading) return unreadCodex("the Codex session was not read");
  return reading.ref.handle ? handleFacts(readings, reading.ref.handle) : reading.facts;
}

// A listed Claude job that no record names.
export function jobFacts(readings: WorkerReadings, id: string): WorkerFacts {
  return claudeFacts(readings, id, false);
}
