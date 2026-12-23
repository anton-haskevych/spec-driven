import { codexThread } from "../runtime/identity";
import type { Result } from "../core/result";
import { doubted, livenessOf } from "../runtime/liveness";
import type { HostReading, HostSnapshot } from "../runtime/worker-host";
import { callerContext } from "../runtime/caller-context";
import { ownSessionId } from "../sessions/own";
import { claimStateOf, sessionHoldsClaim } from "./claim-state";
import type { CrewDeps } from "./deps";
import { knownWorker } from "./known-worker";
import { readReleased, type ReleasedLaunch } from "./launch-released";
import type { participants, RecordedLaunch } from "./machine-participants";
import { receiptId, workerTitle, reservationOf } from "./reservations-document";
import { type CodexReading, type WorkerReadings } from "./worker-facts";
import { observedMessage } from "./worker-followup";
import type { WorkerReservation } from "./worker-ownership";

type Target = Pick<WorkerReservation, "repository" | "run" | "launchKey">;
type Records = Pick<NonNullable<ReturnType<typeof participants>>, "workers" | "launches">;

// Another Claude home would list its own sessions and none of these workers, so everyone would look dead.
function homeProblem(claude: HostSnapshot, deps: CrewDeps, confirmed: string | undefined): string | undefined {
  if (confirmed && confirmed !== deps.claudeHome) return "this session uses another Claude home than the crews on this computer";
  if (!confirmed && !ownClaudeSession(deps)) return "no Claude session has confirmed this Claude home yet";
  return blindness(claude, deps);
}

const ownClaudeSession = (deps: Pick<CrewDeps, "env">) => callerContext() ? undefined : ownSessionId(deps.env);

// A session that can't find itself in the list, in a sandbox for example, can't conclude anything from who is missing.
export function blindness(claude: HostSnapshot, deps: Pick<CrewDeps, "env">): string | undefined {
  const own = ownClaudeSession(deps);
  if (!own) return;
  const { sessionId, facts } = claude.of(own);
  return sessionId === own && livenessOf(facts).kind === "running" ? undefined
    : "the Claude session list does not show this session";
}

// A list from the wrong home shows none of the others.
export function distrusted({ of, listed, incomplete }: HostSnapshot, unread: string): HostSnapshot {
  const doubt = ({ turnEnded, ...reading }: HostReading): HostReading => {
    const facts = reading.facts.runtime === "claude" ? doubted(reading.facts, unread) : reading.facts;
    return { ...reading, facts, ...(facts === reading.facts && turnEnded && { turnEnded }) };
  };
  return { of: id => doubt(of(id)), listed: listed.map(doubt), ...(incomplete && { incomplete }) };
}

// Read again for every decision: a worker can resume between two of them.
export function readWorkers(deps: CrewDeps, repository: string, confirmedHome: string | undefined, codex: readonly CodexReading[] = []): WorkerReadings {
  const claude = deps.hosts.claude.listNow!();
  const problem = homeProblem(claude, deps, confirmedHome);
  return { claude: problem ? distrusted(claude, problem) : claude,
    codex, messageNow: observedMessage, claimNow: claimStateOf,
    holdsClaim: worker => sessionHoldsClaim(repository, worker), now: deps.now(), host: deps.machine?.host ?? "" };
}

export function readClosedLaunches(repository: string): Result<ReleasedLaunch[]> {
  try { return { ok: true, value: readReleased(repository) }; }
  catch (error) { return { ok: false, reason: "cannot read the closed launches: " + (error instanceof Error ? error.message : String(error)) }; }
}

// Closed launches can only free a record, so a folder that cannot be read frees none.
export function closedLaunches(repository: string): ReleasedLaunch[] {
  const read = readClosedLaunches(repository);
  return read.ok ? read.value : [];
}

function unreservedThread(entry: RecordedLaunch, records: Records): boolean {
  const reserved = records.workers.get(entry.repository)?.some(row => receiptId(row) === entry.id
    && reservationOf(row).run === entry.run && workerTitle(reservationOf(row).target) === entry.title);
  return !reserved && codexThread(entry.id) !== undefined;
}

export async function readCodex(deps: CrewDeps, records: Records | undefined,
  relevant: (target: Omit<Target, "launchKey"> & Partial<Target>) => boolean = () => true): Promise<CodexReading[]> {
  if (!records) return [];
  const reserved: Omit<CodexReading, "reading">[] = [...records.workers.values()].flat().flatMap(row => row.state === "owned"
    && row.handle.session.source.runtime === "codex" && row.handle.reservation.checkout && relevant(row.handle.reservation)
    ? [{ known: knownWorker(row.handle), handle: row.handle, observedMessage: observedMessage(row.handle.reservation) }] : []);
  const orphans = [...records.launches.values()].filter(entry => relevant(entry) && unreservedThread(entry, records))
    .map(({ id, title }) => ({ known: { id, title } }));
  const asked: typeof reserved = [...reserved, ...orphans];
  if (!asked.length) return [];
  const readings = await deps.hosts.codex.list(asked.map(({ known }) => known));
  return asked.map((entry, i) => ({ ...entry, reading: readings[i] ?? { id: entry.known.id, facts: { runtime: "codex", turn: { unread: "no answer from Codex" } } } }));
}
