import type { Agent } from "../sessions/agents";
import { runIdentity } from "./background-admission";
import type { CrewDeps, RunFileStore } from "./deps";
import { heldWork } from "./held-work";
import { endedRows, executePicks, type Hold } from "./holds";
import type { CodexReading } from "./worker-facts";
import { participant } from "./machine-participants";
import { receiptId, workerTitle, reservationOf, type ReservedWorker } from "./reservations-document";
import type { LaunchedEntry, RunFile } from "./run-state";
import type { Pick } from "./pick";

function matchesJob(row: ReservedWorker, agent: Agent) {
  const r = reservationOf(row);
  const session = "handle" in row ? row.handle.session : row.session;
  return receiptId(row) === agent.id && agent.kind === "background" && agent.cwd === r.cwd
    && agent.name === workerTitle(r.target) && !!session && session.id === agent.sessionId
    && !agent.identityUnverified;
}

export function pendingLaunches(store: RunFileStore, text: string, deps: CrewDeps, run: RunFile, agents: Agent[], at: string,
  codex: readonly CodexReading[] = []) {
  const verified = new Map<string, ReservedWorker>();
  const extra: Pick[] = [];
  const recovered: LaunchedEntry[] = [];
  const warnings: string[] = [];
  const unsafe = new Set<string>();
  // Rows of ended workers that a recovered launch of the same target takes the place of.
  const replaced: LaunchedEntry[] = [];
  if (!deps.machine?.automatic) return { extra, recovered, replaced, warnings, unsafe, verified };
  const current = runIdentity(store, text, deps.machine.host);
  if (!current) return;
  const records = participant(current.repository, false);
  if (!records) return;
  const local = records.workers.filter(row => reservationOf(row).run === current.run);
  for (const entry of run.launched) {
    const agent = agents.find(a => a.id === entry.id);
    const matches = local.filter(row => agent && agent.name === entry.title && matchesJob(row, agent)
      && reservationOf(row).generation === current.generation);
    if (matches.length === 1 && run.launched.filter(e => e.id === entry.id).length === 1 && agents.filter(a => a.id === entry.id).length === 1) {
      verified.set(entry.id, matches[0]!);
      continue;
    }
    unsafe.add(entry.id);
    warnings.push(agent?.identityUnverified && agent.waitingFor
      ? entry.title + " held · " + agent.waitingFor : "Verify job identity before close-out: " + entry.title);
  }
  let holds: Hold[] | undefined;
  const freed = (title: string) => {
    const rows = run.launched.filter(e => e.title === title);
    if (!rows.length) return rows;
    holds ??= heldWork(deps, current.repository, records, codex).holds;
    const ended = endedRows(title, current.run, records, holds);
    return rows.every(e => ended.some(old => old.id === e.id)) ? rows : undefined;
  };
  for (const row of records.workers) {
    const r = reservationOf(row);
    const id = receiptId(row);
    const title = workerTitle(r.target);
    if (r.run === current.run && id && run.launched.some(e => e.id === id && e.title === title)) continue;
    const agent = id && agents.find(a => a.id === id);
    const freedRows = r.run === current.run && r.generation === current.generation && id && agent && matchesJob(row, agent)
      && agents.filter(a => a.id === id).length === 1 && !run.launched.some(e => e.id === id) && freed(title);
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
  holds ??= heldWork(deps, current.repository, records, codex).holds;
  extra.push(...executePicks(holds.filter(hold => hold.source === "row" && hold.run !== current.run)));
  return { extra, recovered, replaced, warnings, unsafe, verified };
}
