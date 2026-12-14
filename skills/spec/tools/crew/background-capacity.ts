import { realpathSync } from "node:fs";
import { gitAt, gitCommonDir } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { sameSource, sessionKey } from "../runtime/identity";
import type { SourceCoverage, SessionRef, SourceRef } from "../runtime/sessions";
import type { Agent } from "../sessions/agents";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { unavailable, type MachineIndex } from "./machine-index";
import { participants } from "./machine-participants";
import { accountCapacity, validateCapacitySources, type CapacityInventory, type CapacityJob, type WorkerRun } from "./worker-authority";

export interface BackgroundObservation {
  coverage: readonly SourceCoverage[];
  inventory: CapacityInventory;
  jobs: Array<{ ref: SessionRef; job: CapacityJob }>;
}

function agentJobs(agents: Agent[], runner: Runner, source: SourceRef) {
  const result: BackgroundObservation["jobs"] = [];
  const seen = new Set<string>();
  for (const agent of agents) {
    if (agent.kind === "interactive" && !/\b(execute|babysit)\b/.test(agent.name ?? "")) continue;
    if (!agent.sessionId || (agent.kind !== "interactive" && agent.kind !== "background")) return;
    if (agent.kind === "background" && (!agent.id || seen.has(agent.id) || !agent.state)) return;
    if (agent.id) seen.add(agent.id);
    const common = gitCommonDir(gitAt(agent.cwd, runner));
    if (!common.ok) return;
    result.push({ ref: { source, id: agent.sessionId }, job: {
      repository: realpathSync.native(common.value), cwd: agent.cwd, jobId: agent.id, name: agent.name,
      state: agent.state ?? "unknown", background: agent.kind === "background",
    } });
  }
  return result;
}

export function rosterObservation(index: MachineIndex, sample: string, agents: Result<Agent[]>, runner: Runner, source: SourceRef = CLAUDE_CODE_SOURCE): Result<BackgroundObservation> {
  if (!agents.ok) return agents;
  const jobs = agentJobs(agents.value, runner, source);
  if (!jobs) return unavailable;
  const repositories = index.repositories.map(repository => ({
    repository, launches: [], claims: [], registrations: [],
    jobs: jobs.filter(row => row.job.repository === repository).map(row => row.ref),
  }));
  return { ok: true, value: {
    inventory: { repositories, machine: index.machine, complete: true, sample },
    coverage: [{ source, state: "complete" }], jobs,
  } };
}

export function backgroundCapacity(index: MachineIndex, current: WorkerRun, observation: BackgroundObservation, automatic = false) {
  const { inventory, coverage, jobs } = observation;
  const records = participants(index, false);
  // A normal background adapter observes its native roster. Every other host
  // must have a durable reservation for each launch. Count those slots even
  // when that host is idle. Never infer completion from a foreign roster.
  const source = current.owner.session.source;
  const required = automatic ? { ...index, configured: index.configured.filter(s => sameSource(source, s)) } : index;
  if (!records || !validateCapacitySources(required, inventory, coverage, [source, ...jobs.map(row => row.ref.source)]))
    return unavailable;
  const { workers, launches } = records;
  const local = workers.get(current.repository);
  if (!local) return unavailable;
  workers.delete(current.repository);
  const map = new Map<string, CapacityJob>();
  const ids = new Set<string>();
  for (const { ref, job } of jobs) {
    const key = sessionKey(ref);
    if (!ref.id || map.has(key) || !index.repositories.includes(job.repository)) return unavailable;
    if (job.jobId) {
      if (ids.has(job.jobId) || !sameSource(ref.source, current.owner.session.source)) return unavailable;
      ids.add(job.jobId);
    }
    map.set(key, job);
  }
  return accountCapacity({ current, local, other: workers, launches }, map, inventory.repositories);
}
