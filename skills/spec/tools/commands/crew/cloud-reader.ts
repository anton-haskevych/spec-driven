import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import type { CarryPorts, CloudBranch } from "../../crew/actions/carry-cloud";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import { localCloudHistory } from "../../crew/read-cloud-branch";
import { isLeavingDue } from "../../crew/rules/cloud-step";
import type { Worker } from "../../crew/rules/crews";
import { observedBranches } from "../../sync/cloud-tips";
import { fetchWorkerCommits } from "../../sync/fetch";

interface History { id: string; base: string; tip: string }
type Observations = Map<string, Result<CloudBranch>>;

export function cloudReader({ hub, project }: ProjectCrews, deps: CrewDeps, folderOf: (worker: Worker) => string | undefined): CarryPorts["readBranches"] {
  const cache = new Map<string, CloudBranch>();
  return async (workers, mode) => {
    const seen = observedBranches(hub, project, mode === "local" ? workers[0]?.cloud?.branch : undefined), results: Observations = new Map();
    const clones = new Map<string, History[]>();
    for (const worker of workers) {
      const { id, cloud } = worker, { base, branch } = cloud!, cwd = folderOf(worker);
      const observed = seen.ok ? seen.value.get(branch) : undefined;
      const tip = observed === null && cloud?.delivered ? cloud.delivered : observed;
      if (!base && isLeavingDue(worker, deps.now().getTime())) results.set(id, { ok: true, value: { commits: [] } });
      else if (!cwd || !base || tip === undefined) results.set(id, { ok: false, reason: seen.ok ? "no current observation of this branch in its clone" : seen.reason });
      else if (tip === null || tip === base) results.set(id, { ok: true, value: { commits: [], ...(tip && { tip }) } });
      else {
        const group = clones.get(cwd) ?? [];
        group.push({ id, base, tip });
        clones.set(cwd, group);
      }
    }
    await Promise.all([...clones].map(([cwd, histories]) => readClone(cwd, deps, histories, results, cache, mode)));
    return results;
  };
}

async function readClone(cwd: string, deps: CrewDeps, histories: History[], results: Observations, cache: Map<string, CloudBranch>, mode?: "prepare" | "local") {
  const git = gitAt(cwd, deps.runner);
  const missing = mode === "local" ? new Set<string>() : await fetchWorkerCommits({ cwd, git, network: deps.asyncRunner }, histories.flatMap(({ base, tip }) => [base, tip]));
  for (const { id, base, tip } of histories) {
    const key = JSON.stringify([cwd, base, tip]), known = cache.get(key);
    if (missing.has(base) || missing.has(tip)) results.set(id, { ok: false, reason: "origin did not supply this worker’s commits" });
    else if (mode === "prepare") results.set(id, { ok: true, value: { tip, commits: [] } });
    else if (known) results.set(id, { ok: true, value: known });
    else {
      const log = localCloudHistory(git, base, tip);
      if (!log.ok) results.set(id, log);
      else {
        const value = { tip, commits: log.value };
        cache.set(key, value);
        results.set(id, { ok: true, value });
      }
    }
  }
}
