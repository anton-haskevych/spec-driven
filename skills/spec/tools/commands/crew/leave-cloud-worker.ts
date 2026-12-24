import type { Seamed } from "../../core/git-seams";
import type { Result } from "../../core/result";
import { askToLeave } from "../../crew/actions/leave-cloud";
import { workerRow } from "../../crew/actions/worker-row";
import { readPushed } from "../../crew/cloud-observer";
import { cloudSight } from "../../crew/cloud-sight";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Leaving } from "../../crew/rules/cloud-run";
import { isLeavingDue } from "../../crew/rules/cloud-step";
import { occupies, type Worker } from "../../crew/rules/crews";
import { carryCloudWork } from "./cloud-ports";
import type { CrewWorkers } from "./crew-workers";
import type { Report } from "./tick-world";

// A person stops a cloud worker or wants its phase back here.

interface LeavingCloud { crews: ProjectCrews; deps: CrewDeps & Seamed; by: string; workers: CrewWorkers }

export function confirmedBy(worker: Worker, { hub }: ProjectCrews, { runner }: Pick<CrewDeps, "runner">): number {
  const seen = readPushed(worker, cloudSight(hub, runner));
  return seen.ok ? seen.value.report?.acknowledged ?? 0 : 0;
}

// Undefined: it has its five minutes. Else it left at once, and what is there to say about that.
export async function leaveCloud({ crews, deps, by, workers }: LeavingCloud, worker: Worker, wish: Omit<Leaving, "by">): Promise<Result<string[] | undefined>> {
  const { store } = crews, { id, title, run = "" } = worker;
  if (worker.state === "starting") return { ok: false, reason: `${title} is just starting. Try again in a few minutes` };
  // Nobody ticks for a crew without an overseer, or it was asked to leave long ago and nobody looked.
  const isAlone = store.read().runs.find((each) => each.id === run)?.overseer === undefined, atOnce = isAlone || isLeavingDue(worker, deps.now().getTime());
  const refused = await askToLeave(workers, workerRow(store, by, id), wish, { confirmed: confirmedBy(worker, crews, deps), atOnce });
  if (refused !== undefined) return { ok: false, reason: refused };
  if (!atOnce) return { ok: true, value: undefined };
  const report: Report = { done: [], forYou: [], once: [] };
  await carryCloudWork({ crews, deps, run, by }, workers, report);
  const left = store.read().workers.find((each) => each.id === id), lines = [...report.forYou, ...report.once];
  return left && occupies(left) ? { ok: false, reason: [`${title} is to leave, and it could not be closed yet. Say it again in a moment`, ...lines].join("\n") } : { ok: true, value: lines };
}
