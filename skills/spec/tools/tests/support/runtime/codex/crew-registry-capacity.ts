import type { ManagedWorldSample } from "../../crew/managed-world";
import { realpathSync } from "node:fs";
import { gitAt, gitCommonDir } from "../../../../core/git";
import type { Result } from "../../../../core/result";
import type { Runner } from "../../../../core/run";
import { participant, participants, type RecordedLaunch } from "../../../../crew/machine-participants";
import { reservationOf, type ReservedWorker } from "../../../../crew/reservations-document";
import { accountCapacity, validateCapacitySources, type Capacity, type CapacityInventory, type CapacityJob, type WorkerRun } from "../../../../crew/worker-authority";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { checkoutPath } from "../../../../launch/request";
import { loadAgents, type Agent } from "../../../../sessions/agents";
import { capacityRoster } from "../../../../sessions/capacity-roster";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../../../../sessions/own";
import { ownerOf } from "../../../../workspaces/owner";
import { sameSession, sameSource, sessionKey } from "../../../../runtime/identity";
import type { SourceRef } from "../../../../runtime/sessions";
import type { NativeWorkspace } from "../../../../runtime/codex/managed";
import { workerHelper } from "./worker-helper";

const refusal = (reason: string) => ({ ok: false, reason: reason + " Preserve any reservations." } as const);
const rosterHold = (reason: string) => refusal(reason + " Check claude agents --json --all locally and verify unresolved jobs.");
const reservationHold = () => refusal("Cannot verify crew reservations. Check local run ownership and pending operations.");
const conflict = () => refusal("Session and reservation evidence conflict. Verify the exact worker, owner and assigned checkout.");

function sessionOf(worker: ReservedWorker) {
  return "handle" in worker ? worker.handle.session : worker.session;
}

type OutsideWork = { jobs: Map<string, CapacityJob>; recognized: Set<string> };
export type CapacityObservation = CapacityInventory & { live: NativeWorkspace; roster?: string; outside?: OutsideWork };
type Repositories = Map<string, ReservedWorker[]>;

function locationReader(current: WorkerRun, trees: string[], runner: Runner, other: Repositories) {
  const { repository } = current;
  return (cwd: string, source: string): Result<string> => {
    const unavailable = () => refusal(source + " directory unavailable. Verify that its original checkout is accessible.");
    if (!checkoutPath(cwd)) return unavailable();
    let path: string;
    try { path = realpathSync.native(cwd); } catch { return unavailable(); }
    if (ownerOf(path, trees)) return { ok: true, value: repository };
    const missing = () => refusal(source + " Git location unverified. Check that the checkout has a readable Git common directory.");
    try {
      const dir = gitCommonDir(gitAt(path, runner));
      if (!dir.ok || !checkoutPath(dir.value)) return missing();
      const common = realpathSync.native(dir.value);
      if (common === repository) return conflict();
      if (!current.capacityScope && !other.has(common)) {
        const workers = participant(common)?.workers;
        if (!workers) return reservationHold();
        other.set(common, workers);
      }
      return other.has(common) ? { ok: true, value: common } : conflict();
    } catch { return missing(); }
  };
}

interface Inspection {
  current: WorkerRun;
  local: ReservedWorker[];
  outside?: OutsideWork;
  other: Repositories;
  launches?: Map<string, RecordedLaunch>;
  locate: ReturnType<typeof locationReader>;
}

function inspectJobs({ current: { repository, owner }, local, other, locate, outside }: Inspection,
  live: NativeWorkspace, agents: Agent[]): Result<Map<string, CapacityJob>> {
  const jobs = new Map<string, CapacityJob>(outside?.jobs);
  const sessions = live.snapshot.sessions;
  const controller = sessions.find(row => sameSession(row.ref, owner.session));
  const observed = new Set<ReservedWorker>();
  for (const row of live.snapshot.sessions) {
    if (sameSession(row.ref, owner.session) || outside?.recognized.has(sessionKey(row.ref))) continue;
    const location = locate(row.cwd, "Native session");
    if (!location.ok) return location;
    if (location.value === repository) {
      const worker = local.find(w => reservationOf(w).cwd === row.cwd);
      const ref = worker && sessionOf(worker);
      if (controller && workerHelper(row, owner.session, controller.cwd)) continue;
      // Recon may already be active when a lost reply leaves only the saved root.
      if (worker && ref && workerHelper(row, ref, reservationOf(worker).cwd)
        && sessions.some(s => sameSession(s.ref, ref))) continue;
      // Between thread/start and its first persisted readback an unnamed idle
      // root may appear. It never supplies ownership or frees a slot.
      if (!worker || observed.has(worker) || row.cwd !== reservationOf(worker).cwd || row.parent || row.continuation
        || (ref ? !sameSession(ref, row.ref) : worker.state !== "outcome-unknown"
          || !sameSource(row.ref.source, LOCAL_CODEX) || row.status !== "idle" || row.name || row.attention)) return conflict();
      observed.add(worker);
      continue;
    }
    if (outside && !other.get(location.value)?.some(w => {
      const ref = sessionOf(w);
      return ref && sameSession(ref, row.ref);
    })) return conflict();
    jobs.set(sessionKey(row.ref), { ...row, repository: location.value, state: row.attention ? "blocked" : "working" });
  }
  return reconcileRoster({ repository, locate, jobs }, live, agents);
}

function reconcileRoster({ repository, locate, jobs }: Pick<Inspection, "locate"> & {
  repository: string; jobs: Map<string, CapacityJob>;
}, live: NativeWorkspace, agents: Agent[]): Result<Map<string, CapacityJob>> {
  for (const path of live.startDirs.values()) {
    const location = locate(path, "Session start");
    if (!location.ok) return location;
    if (location.value === repository) return conflict();
  }
  for (const agent of agents) {
    if (agent.state === "done" || agent.state === "stopped") continue;
    const ref = legacyClaudeRef(agent.sessionId);
    const key = sessionKey(ref);
    const prior = jobs.get(key);
    const location = locate(agent.cwd, "Claude roster");
    if (!location.ok) return location;
    if (location.value === repository || (prior && (prior.cwd !== realpathSync.native(agent.cwd)
      || (prior.name && agent.name && prior.name !== agent.name)))) return conflict();
    jobs.set(key, { repository: location.value, jobId: agent.id, background: agent.kind === "background",
      cwd: realpathSync.native(agent.cwd), name: agent.name ?? prior?.name, state: agent.state ?? "unknown" });
  }

  return { ok: true, value: jobs };
}

function inspectCapacity(ctx: Inspection, live: NativeWorkspace, agents: Agent[],
  inventory: CapacityInventory["repositories"]): Result<Capacity> {
  const jobs = inspectJobs(ctx, live, agents);
  return jobs.ok ? accountCapacity(ctx, jobs.value, inventory) : jobs;
}

function localReservations(current: WorkerRun, trees: string[], multiple = false) {
  const { owner } = current;
  const local = participant(current.repository)?.workers;
  if (!local || (!multiple && local.length > 1)) return;
  if (new Set(local.map(w => reservationOf(w).cwd)).size !== local.length) return;
  for (const worker of local) {
    const r = reservationOf(worker);
    const ref = sessionOf(worker);
    if (r.run !== current.run || r.generation !== current.generation || r.machine !== owner.machine || r.user !== owner.user
      || (current.spec !== null && r.target.spec !== current.spec) || (r.target.kind !== "execute"
        && (!multiple || !current.spec || !r.heldPr?.baseHead || r.heldPr.deployGate === undefined)) || !sameSource(r.source, LOCAL_CODEX)
      || !trees.slice(1).includes(r.cwd) || (ref && sameSession(ref, owner.session))) return;
  }
  return local;
}

export function observedCapacity(current: WorkerRun, observation: CapacityObservation,
  context: { trees: string[]; required: SourceRef[]; sample: string; status?: boolean; exclusive?: ManagedWorldSample["exclusive"] }, runner: Runner): Result<Capacity> {
  const { live, repositories } = observation;
  const { trees, required, sample } = context;
  const { sessions, coverage } = live.snapshot;
  const scope = current.capacityScope;
  if (!scope || scope.machine !== current.owner.machine || !scope.repositories.includes(current.repository)
    || observation.sample !== sample || !validateCapacitySources(scope, observation, coverage,
      [...required, current.owner.session.source, ...sessions.map(row => row.ref.source)])) return reservationHold();
  const local = localReservations(current, trees, true);
  if (!local) return reservationHold();
  const records = participants(scope);
  if (!records) return reservationHold();
  const { workers: other, launches } = records;
  other.delete(current.repository);
  const ctx = { current, local, other, launches, locate: locationReader(current, trees, runner, other) };
  if (context.exclusive) {
    if (!context.exclusive.current() || context.exclusive.sample !== sample || !observation.outside
      || coverage.length !== 1 || !sameSource(context.exclusive.source, LOCAL_CODEX)
      || observation.roster !== undefined || live.startDirs.size || live.claudeProcesses.size) return conflict();
    return inspectCapacity({ ...ctx, outside: observation.outside }, live, [], repositories);
  }
  const peer = live.snapshot.coverage.find(row => sameSource(row.source, CLAUDE_CODE_SOURCE));
  if (peer?.state === "verified-absent") {
    if (observation.roster !== undefined || live.startDirs.size || live.claudeProcesses.size) return conflict();
    return inspectCapacity(ctx, live, [], repositories);
  }
  if (peer?.state !== "complete" || typeof observation.roster !== "string") return reservationHold();
  const agents = capacityRoster(observation.roster);
  return agents.ok ? inspectCapacity(ctx, live, agents.value, repositories) : agents;
}

// The paired receipt trial requests both readers explicitly. Registry admission never calls this adapter.
export function machineCapacity(current: WorkerRun, live: NativeWorkspace, trees: string[], runner: Runner): Result<Capacity> {
  try {
    const local = localReservations(current, trees);
    if (current.capacityScope || !local || live.snapshot.coverage.length !== 2 || ![LOCAL_CODEX, CLAUDE_CODE_SOURCE].every(source =>
      live.snapshot.coverage.some(row => sameSource(row.source, source) && row.state === "complete"))) return reservationHold();
    let text: string | undefined;
    const decoded = loadAgents({ run(argv) {
      const reply = runner.run(argv, { timeoutMs: 3000 });
      if (!reply.code && !reply.stderr) text = reply.stdout;
      return reply;
    } });
    if (text === undefined) return rosterHold("Claude roster unavailable.");
    const agents = capacityRoster(text, decoded);
    if (!agents.ok) return agents;
    const other: Repositories = new Map();
    const locate = locationReader(current, trees, runner, other);
    return inspectCapacity({ current, local, other, locate }, live, agents.value, []);
  } catch { return reservationHold(); }
}
