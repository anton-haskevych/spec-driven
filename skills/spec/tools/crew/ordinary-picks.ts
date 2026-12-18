import { parseLaunchTitle } from "../launch/title";
import type { Agent } from "../sessions/agents";
import { runIdentity } from "./background-admission";
import type { CrewDeps, RunFileStore } from "./deps";
import { participant } from "./machine-participants";
import { receiptId, workerTitle } from "./ordinary-capacity";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import type { LaunchedEntry, RunFile } from "./run-state";
import { workKey, pickRows, type Pick, type PickInputs } from "./pick";

function matchesJob(row: ReservedWorker, agent: Agent) {
  const r = reservationOf(row);
  const session = "handle" in row ? row.handle.session : row.session;
  return receiptId(row) === agent.id && agent.kind === "background" && agent.cwd === r.cwd
    && agent.name === workerTitle(r.target) && !!session && session.id === agent.sessionId
    && !agent.identityUnverified;
}

export function pendingLaunches(store: RunFileStore, text: string, deps: CrewDeps, run: RunFile, agents: Agent[], at: string) {
  const verified = new Map<string, ReservedWorker>();
  const extra: Pick[] = [];
  const recovered: LaunchedEntry[] = [];
  const warnings: string[] = [];
  const unsafe = new Set<string>();
  let occupied = 0;
  if (!deps.machine?.automatic) return { extra, recovered, warnings, unsafe, occupied, verified };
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
  for (const row of records.workers) {
    const r = reservationOf(row);
    const id = receiptId(row);
    const title = workerTitle(r.target);
    if (r.run === current.run && id && run.launched.some(e => e.id === id && e.title === title)) continue;
    const agent = id && agents.find(a => a.id === id);
    if (r.run === current.run && r.generation === current.generation && id && agent && matchesJob(row, agent)
      && !run.launched.some(e => e.id === id)) {
      recovered.push({ id, title, at: r.dispatchedAt ?? at });
      continue;
    }
    if (r.target.kind === "execute") {
      extra.push({ spec: r.target.spec, phase: r.target.id });
      if (r.run === current.run) occupied++;
    }
    if (r.run === current.run) warnings.push("Dispatch unconfirmed. Preserve slot and target for " + title);
  }
  for (const entry of records.launches) {
    const t = parseLaunchTitle(entry.title);
    if (entry.run !== current.run && t?.sub === "execute" && t.phase) extra.push({ spec: t.spec, phase: t.phase });
  }
  return { extra, recovered, warnings, unsafe, occupied, verified };
}

export function ordinaryPicks(world: { ready: PickInputs["ready"]; states: PickInputs["states"]; layouts: PickInputs["layouts"] }, run: RunFile & { runner: string }, out: Pick[], retry: readonly Pick[], slots: number) {
  const key = (work: Pick) => workKey(work, world.states, world.layouts);
  const busy = new Set(out.map(key));
  const relaunches = retry.filter(work => {
    const phase = world.states.get(work.spec)?.phases.find(p => p.id === work.phase);
    if (phase?.edges.needs?.some(id => out.some(p => p.spec === work.spec && p.phase === id))) return false;
    if (busy.has(key(work))) return false;
    busy.add(key(work));
    return true;
  });
  const fresh = pickRows({ ready: world.ready, states: world.states, layouts: world.layouts, busy, launched: out,
    unanswered: run.unanswered, slots: Math.max(0, slots - relaunches.length), me: run.runner });
  return { relaunches, fresh };
}
