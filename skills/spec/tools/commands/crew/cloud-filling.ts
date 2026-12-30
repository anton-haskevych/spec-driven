import { statSync } from "node:fs";
import { rowKey } from "../../core/row-key";
import { workedOn, type ClosedWork } from "../../crew/closed-work";
import type { CrewFacts } from "../../crew/crew-facts";
import type { CrewDeps } from "../../crew/deps";
import type { Pick as Work } from "../../crew/pick";
import { doubtAboutCloud } from "../../crew/rules/cloud-arrivals";
import type { CloudDestination } from "../../crew/rules/cloud-destination";
import { cloudLimit, refillDestination, refillText } from "../../crew/rules/refill";
import { whyNoWorker } from "../../ready/who-runs";
import { APP_NAMES } from "../../runtime/identity";
import { stayAfter, type Placing, type Stay } from "../../crew/rules/cloud-places";
import { cloudKey, ofCrewInCloud, type CrewRun, type Worker } from "../../crew/rules/crews";
import { cloudReference } from "../../crew/cloud-observer";
import { seenPushing } from "../../crew/cloud-sight";
import type { Hub } from "../../hub/open";
import type { TickWorld } from "./tick-world";

const NOTHING_NEW_FROM = 90;

type Deps = Pick<CrewDeps, "claudeHome" | "now" | "hosts">;

export interface CloudRoom { free: number; held?: string }

export function refillProblem(run: CrewRun, { hosts }: Deps) {
  if (run.cloudRefill === "invalid") return refillText(run);
  if (!cloudLimit(run)) return;
  const where = refillDestination(run);
  const key = cloudKey(where?.host ?? "claude");
  if (!hosts[key] || hosts[key].unavailable) return hosts[key]?.unavailable ?? APP_NAMES[key] + " is unavailable";
  if (where && !statSync(where.home, { throwIfNoEntry: false })?.isDirectory())
    return APP_NAMES[key] + " profile is unavailable. Restore the saved profile or change the cloud request.";
}

export function roomInCloud(workers: readonly Worker[], run: CrewRun, { claudeHome, now, hosts }: Deps, hub: Hub, moves: CloudDestination[] = []): CloudRoom {
  const held = refillProblem(run, { claudeHome, now, hosts });
  if (held) return { free: 0, held };
  const limit = cloudLimit(run);
  if (!limit) return { free: 0 };
  const free = Math.max(0, limit - ofCrewInCloud({ workers }, run) - moves.length);
  if (!free) return { free };
  const at = now().getTime();
  const { host: provider, home } = refillDestination(run) ?? { host: "claude", home: claudeHome };
  const host = hosts[cloudKey(provider)];
  if ((host.usage.read(home, at)?.usedPercent ?? 0) >= NOTHING_NEW_FROM) return { free: 0, held: limitLine(host.usage.label) };
  const account = workers.filter(w => w.project === run.project && cloudKey(w.host) === host.name
    && (w.cloud?.profile?.home ?? w.launch?.home ?? claudeHome) === home);
  const doubt = doubtAboutCloud(account, at, seenPushing(hub));
  if (!doubt) return { free };
  if (doubt.room) return { free: moves.some(move => move.host === provider && move.home === home) ? 0 : Math.min(free, doubt.room) };
  return { free: 0, held: neverBegan(doubt.dead, cloudReference(host, doubt.dead)) + " · " + APP_NAMES[host.name] };
}

export const isCloudHeld = (deps: Deps, hub: Hub) => ({ run, crews }: CrewFacts): boolean => roomInCloud(crews.workers, run, deps, hub).held !== undefined;

const limitLine = (label: string) => `${NOTHING_NEW_FROM}% or more of the ${label} is used, so nothing new starts in the cloud by itself. What is ready goes to the workers here`;

const neverBegan = ({ spec, target }: Worker, link?: string) => `${spec} ${target} never began in the cloud${link ? ` (${link})` : ""}, so its machine may not come up. Nothing else goes there by itself for an hour, then one at a time until one begins. What to look at: oversee-crew.md §8`;

export function whyHere({ states, handoffs }: Pick<TickWorld, "states" | "handoffs">, closed: ClosedWork, workers: readonly Worker[]): (work: Work) => Stay | undefined {
  const isMergeBack = new Set(closed.mergeBacks.map(rowKey));
  return (work) => {
    if (work.mergeBack || isMergeBack.has(rowKey(work))) return { why: "it only has to be merged back" };
    const phase = states.get(work.spec)?.phases.find(({ id }) => id === work.phase);
    const refusal = phase && whyNoWorker(work.spec, phase, { place: "cloud", by: "itself" });
    if (refusal) return { why: refusal.why };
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
