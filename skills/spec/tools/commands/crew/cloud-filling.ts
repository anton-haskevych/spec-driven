import { rowKey } from "../../core/row-key";
import { workedOn, type ClosedWork } from "../../crew/closed-work";
import { OFF_CLOUD } from "../../crew/cloud-brief";
import type { CrewFacts } from "../../crew/crew-facts";
import type { CrewDeps } from "../../crew/deps";
import type { Pick as Work } from "../../crew/pick";
import { doubtAboutCloud } from "../../crew/rules/cloud-arrivals";
import { stayAfter, type Placing, type Stay } from "../../crew/rules/cloud-places";
import { cloudKey, ofCrewInCloud, type CrewRun, type Worker } from "../../crew/rules/crews";
import { cloudReference } from "../../crew/cloud-observer";
import type { TickWorld } from "./tick-world";

// How a crew that was given a number of cloud workers keeps them busy by itself.

// The rest of the week belongs to whoever sits at the computer, and to what a person names.
const NOTHING_NEW_FROM = 90;

type Deps = Pick<CrewDeps, "claudeHome" | "now" | "hosts">;

// `held`: why nobody goes there by itself, whatever the number says. It ends without anybody's help.
export interface CloudRoom { free: number; held?: string }

export function roomInCloud(workers: readonly Worker[], run: CrewRun, { claudeHome, now, hosts }: Deps): CloudRoom {
  if (!run.cloudWorkers) return { free: 0 };
  const at = now().getTime();
  const host = hosts["claude-cloud"];
  if ((host.usage.read(claudeHome, at)?.usedPercent ?? 0) >= NOTHING_NEW_FROM) return { free: 0, held: limitLine(host.usage.label) };
  const free = Math.max(0, run.cloudWorkers - ofCrewInCloud({ workers }, run));
  const account = workers.filter(w => w.project === run.project && cloudKey(w.host) === host.name
    && (w.cloud?.profile?.home ?? w.launch?.home ?? claudeHome) === claudeHome);
  const doubt = doubtAboutCloud(account, at);
  if (!doubt) return { free };
  return doubt.room ? { free: Math.min(free, doubt.room) } : { free: 0, held: neverBegan(doubt.dead, cloudReference(host, doubt.dead)) };
}

export const isCloudHeld = (deps: Deps) => ({ run, crews }: CrewFacts): boolean => roomInCloud(crews.workers, run, deps).held !== undefined;

// Nothing in these lines changes with the time: a line that changes calls the overseer each time.
const limitLine = (label: string) => `${NOTHING_NEW_FROM}% or more of the ${label} is used, so nothing new starts in the cloud by itself. What is ready goes to the workers here`;

const neverBegan = ({ spec, target }: Worker, link?: string) => `${spec} ${target} never began in the cloud${link ? ` (${link})` : ""}, so its machine may not come up. Nothing else goes there by itself for an hour, then one at a time until one begins. What to look at: oversee-crew.md §8`;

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
