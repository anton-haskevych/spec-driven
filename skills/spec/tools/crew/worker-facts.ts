import { codexThread } from "../runtime/identity";
import type { ClaimRow } from "../claims/claim-row";
import type { Claim } from "../claims/store";
import { isDeepStrictEqual } from "node:util";
import { livenessOf, momentsAgo, type ClaimFact, type CodexFacts, type Liveness, type WorkerFacts } from "../runtime/liveness";
import type { HostReading, HostSnapshot, KnownWorker } from "../runtime/worker-host";
import { sameHost } from "../sessions/session-doc";
import type { RecordedLaunch } from "./machine-participants";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import { isSession, type Worker } from "./rules/crews";
import type { WorkerHandle, WorkerReservation } from "./worker-ownership";

const TAB_OPENS_MS = 10 * 60_000;
const INDEPENDENT = "independent/";

export interface CodexReading {
  known: Pick<KnownWorker, "id" | "title">;
  // Without it the record of its launch is gone.
  handle?: WorkerHandle;
  reading: HostReading;
  // The follow-up message this reading had seen. Null when that could not be read.
  observedMessage?: string | null;
}

// Everything read for one decision. Which worker a record belongs to is settled here, never by a host.
export interface WorkerReadings {
  claude: HostSnapshot;
  codex: readonly CodexReading[];
  messageNow(reservation: WorkerReservation): string | null | undefined;
  claimNow(row: ReservedWorker): ClaimFact;
  // Whether this Claude worker still holds any claim of the project.
  holdsClaim(worker: string): boolean;
  now: Date;
  host: string;
}

// A tab is reserved before its terminal opens it, and it never gets a row. The time is in its generation (UUIDv7).
// A session that took its phase itself was already running, and its generation has no time.
export const tabGeneration = (now: Date) => Bun.randomUUIDv7("hex", now);

function opening(run: string, now: Date): boolean {
  const generation = run.slice(INDEPENDENT.length);
  return generation[14] === "7" && now.getTime() - parseInt(generation.slice(0, 13).replace("-", ""), 16) < TAB_OPENS_MS;
}

function claudeFacts({ claude }: WorkerReadings, worker: string, justSent: boolean, claim?: ClaimFact): WorkerFacts {
  const { facts } = claude.of(worker);
  return facts.runtime === "claude" ? { ...facts, justSent: justSent || facts.justSent, ...(claim && { claim }) } : facts;
}

const JUST_SENT_MS = 2 * 60_000;

// Whether a worker runs, from its row, one look at its host and the claims.
export function livenessOfWorker(worker: Worker, { facts, changedAt }: HostReading, claims: readonly ClaimRow[], now: number): Liveness {
  if (worker.session === undefined) return livenessOf({ runtime: "not-started" });
  if (facts.runtime === "codex") return livenessOf(facts);
  const { sentAt } = worker;
  const justSent = sentAt !== undefined && now - sentAt < JUST_SENT_MS;
  // A message woke it, and its job file is still the one from before.
  const outdated = justSent && changedAt !== undefined && Date.parse(changedAt) <= sentAt;
  return livenessOf({ ...facts, ...(outdated && { job: "none" as const }), justSent: facts.justSent || justSent, claim: claimOf(worker, claims) });
}

// It releases its claim last, once its hand-off is saved.
function claimOf(worker: Worker, claims: readonly ClaimRow[]): ClaimFact {
  if (claims.some(({ project, session }) => project === worker.project && isSession(worker, session))) return "held";
  return worker.claimedAt === undefined ? "none" : "released";
}

// What its host says about one worker, whatever its records say.
export function readingOf({ claude, codex }: WorkerReadings, worker: string): HostReading {
  if (codexThread(worker) === undefined) return claude.of(worker);
  return codex.find(({ known }) => known.id === worker)?.reading ?? { id: worker, facts: unreadCodex("the Codex worker was not read") };
}

const unreadCodex = (unread: string): CodexFacts => ({ runtime: "codex", turn: { unread } });

function handleFacts({ codex, messageNow }: WorkerReadings, handle: WorkerHandle): WorkerFacts {
  const entry = codex.find((entry) => entry.handle?.reservation.launchKey === handle.reservation.launchKey);
  if (!entry) return unreadCodex("the Codex worker was not read");
  // A message sent since the reading may have woken the worker.
  const seen = messageNow(handle.reservation);
  const same = isDeepStrictEqual(entry.handle, handle) && seen !== null && seen === entry.observedMessage;
  return same ? entry.reading.facts : unreadCodex("the Codex worker changed since it was read");
}

// `rowAt` is the time on this worker's launch row, which is written after the send.
export function reservationFacts(readings: WorkerReadings, row: ReservedWorker, rowAt?: string): WorkerFacts {
  const { machine, source, run } = reservationOf(row);
  if (!sameHost(machine, readings.host)) return { runtime: "other-machine" };
  if ("handle" in row) return handleFacts(readings, row.handle);
  const id = row.session?.id ?? row.backgroundId;
  if (!id) return { runtime: "not-started" };
  if (source.runtime === "codex") return unreadCodex("its Codex start was never confirmed");
  return claudeFacts(readings, id, run.startsWith(INDEPENDENT) ? opening(run, readings.now) : momentsAgo(rowAt, readings.now), readings.claimNow(row));
}

export function launchFacts(readings: WorkerReadings, { id, at }: Pick<RecordedLaunch, "id" | "at">): WorkerFacts {
  if (codexThread(id) === undefined)
    return claudeFacts(readings, id, momentsAgo(at, readings.now), readings.holdsClaim(readings.claude.of(id).id) ? "held" : undefined);
  return readings.codex.find(({ known, handle }) => !handle && known.id === id)?.reading.facts
    ?? unreadCodex("the Codex thread was not read");
}

export function claimFacts(readings: WorkerReadings, { claim, status }: { claim: Pick<Claim, "sessionId">; status: string }): WorkerFacts {
  if (status === "remote") return { runtime: "other-machine" };
  if (codexThread(claim.sessionId) === undefined) return claudeFacts(readings, claim.sessionId, false, "held");
  const entry = readings.codex.find(({ known }) => known.id === claim.sessionId);
  if (!entry) return unreadCodex("the Codex session was not read");
  return entry.handle ? handleFacts(readings, entry.handle) : entry.reading.facts;
}
