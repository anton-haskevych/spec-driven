import { readPushed } from "../../crew/cloud-observer";
import { cloudSight } from "../../crew/cloud-sight";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";

// The newest message that a commit of this cloud worker confirms. 0: none, or nobody can read them.
export function confirmedBy(worker: Worker, { hub }: ProjectCrews, { runner }: Pick<CrewDeps, "runner">): number {
  const seen = readPushed(worker, cloudSight(hub, runner));
  return seen.ok ? seen.value.report?.acknowledged ?? 0 : 0;
}
