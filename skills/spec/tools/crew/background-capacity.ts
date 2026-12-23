import { realpathSync } from "node:fs";
import { gitAt, gitCommonDir } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { sameSource, sessionKey } from "../runtime/identity";
import type { SourceCoverage, SessionRef } from "../runtime/sessions";
import { livenessOf } from "../runtime/liveness";
import type { HostSnapshot } from "../runtime/worker-host";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { unavailable, type MachineIndex } from "./machine-index";
import { participants } from "./machine-participants";
import { accountCapacity, validateCapacitySources, type CapacityInventory, type CapacityJob, type WorkerRun } from "./worker-authority";

export interface BackgroundObservation {
  coverage: readonly SourceCoverage[];
  inventory: CapacityInventory;
  jobs: Array<{ ref: SessionRef; job: CapacityJob }>;
}

const source = CLAUDE_CODE_SOURCE;

function listedJobs({ listed, incomplete }: HostSnapshot, runner: Runner) {
  if (incomplete) return;
  const result: BackgroundObservation["jobs"] = [];
  for (const { id, sessionId, title, cwd, tab, facts } of listed) {
    if (tab && !/\b(execute|babysit)\b/.test(title ?? "")) continue;
    const common = cwd ? gitCommonDir(gitAt(cwd, runner)) : undefined;
    if (!sessionId || !cwd || !common?.ok) return;
    result.push({ ref: { source, id: sessionId }, job: {
      repository: realpathSync.native(common.value), cwd, ...(!tab && { jobId: id }), name: title,
      state: livenessOf(facts).kind, background: !tab,
    } });
  }
  return result;
}

export function rosterObservation(index: MachineIndex, sample: string, claude: HostSnapshot, runner: Runner): Result<BackgroundObservation> {
  const jobs = listedJobs(claude, runner);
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
