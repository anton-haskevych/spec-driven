import { readPushed } from "../../crew/cloud-observer";
import { cloudSight } from "../../crew/cloud-sight";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Worker } from "../../crew/rules/crews";

export function confirmedBy(worker: Worker, { hub }: ProjectCrews, { runner }: Pick<CrewDeps, "runner">) {
  const seen = readPushed(worker, cloudSight(hub, runner));
  if (!seen.ok) return seen;
  const { branch, report } = seen.value;
  if (!branch.readAt || !branch.tip) return { ok: false as const, reason: "the cloud branch has not been read" };
  return { ok: true as const, value: { confirmed: report?.acknowledged ?? 0, boundary: branch.tip, idle: report?.state.kind === "parked" || report?.state.kind === "done" } };
}
