import { realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
import { livenessOf } from "../runtime/liveness";
import type { HostReading } from "../runtime/worker-host";
import { runIdentity } from "./background-admission";
import type { CrewDeps, RunFileStore } from "./deps";
import { closedLaunches } from "./gather-liveness";
import { currentReadings, heldWork } from "./held-work";
import { endedRows, executePicks, rowLiveness, type Hold } from "./holds";
import { beforePickup } from "./pickup-evidence";
import type { RunLaunch } from "./settle-launch";
import { readingOf, reservationFacts, type CodexReading } from "./worker-facts";
import { participant, readReservations } from "./machine-participants";
import { receiptId, workerTitle, reservationOf, type ReservedWorker } from "./reservations-document";
import type { LaunchedEntry, RunFile } from "./run-state";
import type { Pick } from "./pick";

function matchesJob(row: ReservedWorker, { sessionId, cwd, title }: HostReading) {
  const r = reservationOf(row);
  const session = "handle" in row ? row.handle.session : row.session;
  return cwd === r.cwd && title === workerTitle(r.target) && !!session && session.id === sessionId;
}

// A run's launches with what is known about each worker, and what its reservations still say.
export function pendingLaunches(store: RunFileStore, text: string, deps: CrewDeps, run: RunFile, at: string,
  codex: readonly CodexReading[] = []) {
  const extra: Pick[] = [];
  const recovered: LaunchedEntry[] = [];
  const warnings: string[] = [];
  // Rows of ended workers that a recovered launch of the same target takes the place of.
  const replaced: LaunchedEntry[] = [];
  const judged: RunLaunch[] = [];
  const pending = { extra, recovered, replaced, warnings, judged };
  const repository = realpathSync.native(dirname(dirname(dirname(store.path))));
  const automatic = deps.machine?.automatic ? deps.machine : undefined;
  const current = deps.machine && runIdentity(store, text, deps.machine.host);
  const records = automatic && current && participant(repository, false);
  if (automatic && (!current || !records)) return;
  const readings = currentReadings(deps, repository, codex);
  const released = closedLaunches(repository).filter(({ fact }) => fact?.run === basename(store.path));
  const workers = records ? records.workers : readReservations(repository) ?? [];
  const local = workers.filter(row => reservationOf(row).run === current?.run);
  const untouched = (worker: ReservedWorker) => "handle" in worker ? beforePickup(reservationOf(worker)) : readings.claimNow(worker) === "none";
  const judge = (entry: LaunchedEntry, worker: ReservedWorker): RunLaunch => {
    const reading = readingOf(readings, entry.id);
    return { entry, worker, reading, liveness: livenessOf(reservationFacts(readings, worker, entry.at)), ...(reading.followedUp && untouched(worker) && { toldToStop: true }) };
  };
  for (const entry of run.launched) {
    const worker = local.find(row => receiptId(row) === entry.id && workerTitle(reservationOf(row).target) === entry.title);
    judged.push(worker ? judge(entry, worker) : { entry, reading: readingOf(readings, entry.id), liveness: rowLiveness(entry, readings, released) });
  }
  if (!automatic || !records || !current) return pending;
  let holds: Hold[] | undefined;
  const allHolds = () => holds ??= heldWork(deps, repository, records, codex).holds;
  const freed = (title: string) => {
    const rows = run.launched.filter(e => e.title === title);
    if (!rows.length) return rows;
    const ended = endedRows(title, current.run, records, allHolds());
    return rows.every(e => ended.some(old => old.id === e.id)) ? rows : undefined;
  };
  for (const row of records.workers) {
    const r = reservationOf(row);
    const id = receiptId(row);
    const title = workerTitle(r.target);
    const mine = r.run === current.run && r.generation === current.generation;
    if (r.run === current.run && id && run.launched.some(e => e.id === id && e.title === title)) continue;
    const launch = mine && id ? judge({ id, title, at: r.dispatchedAt ?? at }, row) : undefined;
    if (launch?.liveness.kind === "ended" && !run.launched.some(e => e.id === id)) {
      judged.push(launch);
      continue;
    }
    const freedRows = mine && id && matchesJob(row, readingOf(readings, id)) && !run.launched.some(e => e.id === id) && freed(title);
    if (id && freedRows) {
      replaced.push(...freedRows);
      recovered.push({ id, title, at: r.dispatchedAt ?? at });
      continue;
    }
    if (r.target.kind === "execute") {
      extra.push({ spec: r.target.spec, phase: r.target.id });
    }
    if (r.run === current.run) warnings.push("Dispatch unconfirmed. Preserve slot and target for " + title);
  }
  extra.push(...executePicks(allHolds().filter(hold => hold.source === "row" && hold.run !== current.run)));
  return pending;
}
