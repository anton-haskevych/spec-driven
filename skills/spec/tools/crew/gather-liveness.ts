import type { Result } from "../core/result";
import type { ClaudeWorkers } from "../runtime/worker-readings";
import { sessionHost } from "../runtime/crew-host";
import { ownSessionId } from "../sessions/own";
import { claimStateOf, sessionHoldsClaim } from "./claim-state";
import type { CrewDeps } from "./deps";
import { readReleased, type ReleasedLaunch } from "./launch-released";
import type { participants, RecordedLaunch } from "./machine-participants";
import { receiptId, workerTitle, reservationOf } from "./reservations-document";
import { codexThread, type CodexReading, type WorkerReadings } from "./worker-facts";
import { observedMessage } from "./worker-followup";
import type { WorkerReservation } from "./worker-ownership";

type Target = Pick<WorkerReservation, "repository" | "run" | "launchKey">;
type Records = Pick<NonNullable<ReturnType<typeof participants>>, "workers" | "launches">;

// Another Claude home would list its own sessions and none of these workers, so everyone would look dead.
function homeProblem({ processes }: ClaudeWorkers, deps: CrewDeps, confirmed: string | undefined): string | undefined {
  if (confirmed && confirmed !== deps.claudeHome) return "this session uses another Claude home than the crews on this computer";
  const own = sessionHost() ? undefined : ownSessionId(deps.env);
  if (!own) return confirmed ? undefined : "no Claude session has confirmed this Claude home yet";
  return processes.some(({ sessionId, state }) => sessionId === own && (state === "live" || state === "idle")) ? undefined
    : "the Claude session list does not show this session";
}

// Read again for every decision: a worker can resume between two of them.
export function readWorkers(deps: CrewDeps, repository: string, confirmedHome: string | undefined, codex: readonly CodexReading[] = []): WorkerReadings {
  const claude = deps.workers.claude();
  const problem = homeProblem(claude, deps, confirmedHome);
  return { claude: problem ? { ...claude, processesUnread: claude.processesUnread ?? problem } : claude,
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

function unreservedThread(entry: RecordedLaunch, records: Records): string | undefined {
  const reserved = records.workers.get(entry.repository)?.some(row => receiptId(row) === entry.id
    && reservationOf(row).run === entry.run && workerTitle(reservationOf(row).target) === entry.title);
  return reserved ? undefined : codexThread(entry.id);
}

export async function readCodex(deps: CrewDeps, records: Records | undefined,
  relevant: (target: Omit<Target, "launchKey"> & Partial<Target>) => boolean = () => true): Promise<CodexReading[]> {
  if (!records) return [];
  const reserved = [...records.workers.values()].flat().flatMap(row => row.state === "owned"
    && row.handle.session.source.runtime === "codex" && row.handle.reservation.checkout && relevant(row.handle.reservation)
    ? [{ ref: { thread: row.handle.session.id, title: workerTitle(row.handle.reservation.target), handle: row.handle },
      observedMessage: observedMessage(row.handle) }] : []);
  const orphans = [...records.launches.values()].flatMap(entry => {
    const thread = relevant(entry) ? unreservedThread(entry, records) : undefined;
    return thread ? [{ ref: { thread, title: entry.title } }] : [];
  });
  const asked = [...reserved, ...orphans];
  if (!asked.length) return [];
  const facts = await deps.workers.codex(asked.map(({ ref }) => ref));
  return asked.map((entry, i) => ({ ...entry, facts: facts[i] ?? { runtime: "codex", turn: { unread: "no answer from Codex" } } }));
}
