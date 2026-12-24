import { rowKey } from "../../core/row-key";
import { workedOn, type ClosedWork } from "../../crew/closed-work";
import { OFF_CLOUD } from "../../crew/cloud-brief";
import type { CrewDeps } from "../../crew/deps";
import type { Pick as Work } from "../../crew/pick";
import { stayAfter, type Placing, type Stay } from "../../crew/rules/cloud-places";
import { ofCrewInCloud, type CrewRun, type Worker } from "../../crew/rules/crews";
import { isLimitUsed } from "../../runtime/claude/weekly-limit";
import type { TickWorld } from "./tick-world";

// How a crew that was given a number of cloud workers keeps them busy by itself.

// The rest of the week belongs to whoever sits at the computer, and to what a person names.
const NOTHING_NEW_FROM = 90;

export const isLimitNear = ({ claudeHome, now }: Pick<CrewDeps, "claudeHome" | "now">): boolean => isLimitUsed(NOTHING_NEW_FROM, claudeHome, now().getTime());

export function roomInCloud(workers: readonly Worker[], run: CrewRun, deps: Pick<CrewDeps, "claudeHome" | "now">): number {
  if (!run.cloudWorkers) return 0;
  const free = run.cloudWorkers - ofCrewInCloud({ workers }, run);
  return free > 0 && !isLimitNear(deps) ? free : 0;
}

// No percentage in it: a line that changes calls the overseer each time.
export const LIMIT_LINE = "90% or more of the weekly Claude limit is used, so nothing new starts in the cloud by itself. What is ready starts here as places get free";

export function whyHere({ states, handoffs }: Pick<TickWorld, "states" | "handoffs">, closed: ClosedWork, workers: readonly Worker[]): (work: Work) => Stay | undefined {
  const isMergeBack = new Set(closed.mergeBacks.map(rowKey));
  return (work) => {
    if (work.mergeBack || isMergeBack.has(rowKey(work))) return { why: "it only has to be merged back" };
    if (states.get(work.spec)?.phases.find(({ id }) => id === work.phase)?.cloud === false) return { why: OFF_CLOUD };
    const rows = workers.filter((worker) => workedOn(worker, work));
    return stayAfter(rows) ?? (handoffs?.has(rowKey(work)) && !rows.length ? { why: "it was begun here" } : undefined);
  };
}

export function stayLine(waiting: ReturnType<Placing["waiting"]>, { workers, spec }: CrewRun): string | undefined {
  if (!waiting.length) return undefined;
  const list = waiting.map(({ work, why }) => `${work.spec} ${work.phase} (${why})`).join(", ");
  return workers > 0 ? `Waits for a worker here, because the crew doesn't send it to the cloud by itself: ${list}`
    : `Needs you: this crew has no workers here, and it doesn't send these to the cloud by itself: ${list}. To build them here: crew start${spec === undefined ? "" : ` --spec ${spec}`} --workers 1`;
}
