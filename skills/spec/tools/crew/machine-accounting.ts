import type { Result } from "../core/result";
import { launchTitle, parseLaunchTitle } from "../launch/title";
import { sameSource, sessionKey } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { sameHost } from "../sessions/session-doc";
import type { RecordedLaunch } from "./machine-participants";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import type { Capacity, CapacityInventory, CapacityJob, WorkerRun } from "./worker-authority";

const unsafe = { ok: false, reason: "worker capacity unverified; preserve reservations" } as const;

interface MachineReservations {
  current: WorkerRun;
  local: ReservedWorker[];
  other: Map<string, ReservedWorker[]>;
  launches?: Map<string, RecordedLaunch>;
}

function reconcile(worker: ReservedWorker, jobs: Map<string, CapacityJob>, launches: Map<string, RecordedLaunch>) {
  const r = reservationOf(worker);
  const ref = "handle" in worker ? worker.handle.session : worker.session;
  const title = r.target.kind === "execute" ? launchTitle(r.target.spec, "execute", r.target.id)
    : [r.target.spec, "babysit", r.target.id].join(" ");
  let key = ref && sessionKey(ref);
  if ("backgroundId" in worker && worker.backgroundId) {
    if (!sameSource(r.source, CLAUDE_CODE_SOURCE)) return;
    const id = worker.backgroundId;
    const entry = launches.get(id);
    if (!entry || entry.repository !== r.repository || entry.title !== title || entry.run !== r.run) return;
    const matches = [...jobs].filter(([, job]) => job.jobId === id);
    const match = matches[0];
    if (matches.length > 1 || (match && key && key !== match[0])) return;
    if (match) key = match[0];
    launches.delete(id);
  }
  if ("handle" in worker && ref && r.source.runtime === "codex" && r.checkout !== undefined) {
    const id = "codex-" + ref.id;
    const entry = launches.get(id);
    if (!entry || entry.repository !== r.repository || entry.title !== title || entry.run !== r.run) return;
    launches.delete(id);
  }
  if (!key && [...jobs.values()].some(j => j.repository === r.repository && j.name === title)) return;
  const job = key && jobs.get(key);
  if ("backgroundId" in worker && worker.backgroundId && job && job.jobId !== worker.backgroundId) return;
  if (job && (job.cwd !== r.cwd || job.repository !== r.repository || (job.name && job.name !== title))) return;
  if (job && job.jobId && launches.has(job.jobId)) {
    const entry = launches.get(job.jobId)!;
    const file = r.run === "board" ? "run.md" : "run-" + r.run + ".md";
    if ((!sameSource(r.source, CLAUDE_CODE_SOURCE) && (!ref || job.jobId !== "codex-" + ref.id)) || entry.repository !== r.repository
      || entry.title !== title || (entry.run !== file && entry.run !== r.run)) return;
    launches.delete(job.jobId);
  }
  return { key };
}

export function accountCapacity(context: MachineReservations, jobs: Map<string, CapacityJob>,
  inventory: CapacityInventory["repositories"]): Result<Capacity> {
  const { current: { owner, repository }, local, other } = context;
  const launches = new Map(context.launches);
  const legacy: Capacity["legacy"][number][] = [];
  const otherRepositoryReservations = [];
  const accounted = new Map<string, string>();
  for (const [common, workers] of new Map([...other, [repository, local] as const])) {
    for (const worker of workers) {
      const r = reservationOf(worker);
      const match = reconcile(worker, jobs, launches);
      if (r.repository !== common || !sameHost(r.machine, owner.machine) || !match) return unsafe;
      if (match.key) {
        if (accounted.has(match.key) || match.key === sessionKey(owner.session)) return unsafe;
        accounted.set(match.key, common);
      }
      if (common !== repository) otherRepositoryReservations.push({ ...r, machine: owner.machine });
    }
  }
  for (const [key, job] of jobs) {
    if (accounted.has(key)) continue;
    const title = job.name;
    const parsed = title && parseLaunchTitle(title);
    if (!parsed || (parsed.sub !== "execute" && parsed.sub !== "babysit")) {
      if (job.background || (title && /\b(execute|babysit)\b/.test(title))) return unsafe;
      continue;
    }
    if (!(parsed.phase ?? parsed.group)) return unsafe;
    const receipt = job.jobId && launches.get(job.jobId);
    if (receipt && (receipt.title !== title || receipt.repository !== job.repository)) return unsafe;
    if (receipt) launches.delete(receipt.id);
    legacy.push({ repository: job.repository, machine: owner.machine, run: receipt ? receipt.run : key, title, state: job.state });
    accounted.set(key, job.repository);
  }
  if (launches.size) return unsafe;
  for (const { repository, launches, jobs } of inventory) {
    if ([...launches, ...jobs].some(ref => accounted.get(sessionKey(ref)) !== repository)) return unsafe;
  }
  return { ok: true, value: { legacy, otherRepositoryReservations } };
}
