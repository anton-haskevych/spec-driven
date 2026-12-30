import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import type { CarryPorts, CloudBranch } from "../../crew/actions/carry-cloud";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import { localCloudHistory } from "../../crew/read-cloud-branch";
import { isLeavingDue } from "../../crew/rules/cloud-step";
import type { PushedBranch } from "../../crew/rules/cloud-times";
import type { Worker } from "../../crew/rules/crews";
import type { Hub } from "../../hub/open";
import { pushedBranch } from "../../sync/cloud-tips";
import { fetchWorkerCommits } from "../../sync/fetch";
import { freshnessOf } from "../../sync/keep-current";

interface History { id: string; base: string; tip: string }
type Observations = Map<string, Result<CloudBranch>>;

export function cloudReader({ hub, project }: ProjectCrews, deps: CrewDeps, folderOf: (worker: Worker) => string | undefined): CarryPorts["readBranches"] {
  const cache = new Map<string, CloudBranch>();
  return async (workers, mode) => {
    const results: Observations = new Map(), clones = new Map<string, History[]>(), now = deps.now().getTime(), tried = lastTry(hub, project);
    for (const worker of workers) {
      const { id, cloud } = worker, { base, branch, delivered } = cloud!, cwd = folderOf(worker);
      const seen = pushedBranch(hub, project, branch), problem = whyUnread(worker, seen, { now, tried });
      const tip = seen.ok ? seen.value.tip ?? delivered : undefined;
      if (!base && isLeavingDue(worker, now)) results.set(id, { ok: true, value: { commits: [] } });
      else if (!base) results.set(id, { ok: false, reason: "nobody knows where it began" });
      else if (!cwd) results.set(id, { ok: false, reason: "its folder is gone" });
      else if (problem !== undefined) results.set(id, { ok: false, reason: problem });
      else if (tip === undefined || tip === base) results.set(id, { ok: true, value: { commits: [], ...(tip && { tip }) } });
      else clones.set(cwd, [...clones.get(cwd) ?? [], { id, base, tip }]);
    }
    await Promise.all([...clones].map(([cwd, histories]) => readClone(cwd, deps, histories, results, cache, mode)));
    return results;
  };
}

function lastTry(hub: Hub, project: string): number {
  const freshness = freshnessOf(hub, project);
  return freshness.ok ? freshness.value.tried ?? 0 : Infinity;
}

// An older look is good enough while origin is away. One that ends has until its deadline to push, so its last commits count
// only when origin was asked after that, or when nothing was asked since.
function whyUnread(worker: Worker, seen: Result<PushedBranch>, { now, tried }: { now: number; tried: number }): string | undefined {
  if (!seen.ok) return seen.reason;
  const { readAt } = seen.value, { leaves } = worker.cloud!;
  if (!readAt) return "origin was not asked about its branch yet";
  return leaves && isLeavingDue(worker, now) && readAt < Math.min(leaves.by, tried) ? "origin has not answered since its time was up" : undefined;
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
