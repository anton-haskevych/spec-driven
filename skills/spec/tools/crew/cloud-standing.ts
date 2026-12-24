import { howLongAgo } from "../core/how-long-ago";
import { readPushed, type CloudSight } from "./cloud-observer";
import { hasPushed } from "./rules/cloud-times";
import { knownWorker } from "./worker-ports";
import type { Worker } from "./rules/crews";

// How a worker in Claude's cloud stands, in one line. Its commits and the board are all there is to go by.

export const CLOUD_MARK = "☁";

export interface Standing {
  sight: CloudSight;
  // Of its phase, as the board has them.
  tasks: readonly { done: boolean }[] | undefined;
  now: number;
}

export function cloudLine(worker: Worker, link: string | undefined, { sight, tasks, now }: Standing): string {
  const seen = readPushed(worker, sight), branch = sight.branch(worker);
  const pushed = branch.ok && hasPushed(worker, branch.value) && branch.value.since !== undefined ? `last push seen ${howLongAgo(branch.value.since, now)}` : `nothing pushed since it was started ${howLongAgo(worker.madeAt, now)}`;
  const progress = tasks && `${tasks.filter(({ done }) => done).length} of ${tasks.length} tasks done`;
  return [`${CLOUD_MARK} ${worker.title}`, knownWorker(worker).id, cloudStep(worker, sight), progress, pushed, !seen.ok && seen.reason, link].filter(Boolean).join(" · ");
}

export function cloudStep(worker: Worker, sight: CloudSight): string {
  if (worker.cloud?.leaves) return "was told to stop";
  if (worker.state !== "started") return "is starting";
  const seen = readPushed(worker, sight);
  if (seen.ok && !seen.value.report) return worker.cloud?.secondChanceAt === undefined ? "not at work yet" : "not at work yet, and was told to begin";
  return stepOf(seen.ok ? seen.value.report?.state : undefined);
}

function stepOf(state: { kind: "working" } | { kind: "parked"; question: string } | { kind: "done" } | undefined): string {
  switch (state?.kind) {
    case "parked": return `asks: "${state.question.replace(/\s+/g, " ").trim()}"`;
    case "done": return "says that it is done, and the next tick checks it";
    case "working": case undefined: return "working";
  }
}
