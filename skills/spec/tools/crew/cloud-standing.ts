import { howLongAgo } from "../core/how-long-ago";
import type { CloudNative } from "../runtime/worker-host";
import { stopStatus } from "./rules/cloud-run";
import { cloudReference, readPushed, type CloudSight } from "./cloud-observer";
import type { CloudState } from "./rules/cloud-report";
import { knownWorker } from "./worker-identity";
import { APP_NAMES } from "../runtime/identity";
import type { Worker } from "./rules/crews";

export const CLOUD_MARK = "☁";

export interface Standing {
  sight: CloudSight;
  // Of its phase, as the board has them.
  tasks: readonly { done: boolean }[] | undefined;
  now: number;
}

export function cloudLine(worker: Worker, host: CloudNative, { sight, tasks, now }: Standing): string {
  const seen = readPushed(worker, sight);
  const link = cloudReference(host, worker, seen.ok ? seen.value.report?.session : undefined);
  const progress = tasks && `${tasks.filter(({ done }) => done).length} of ${tasks.length} tasks done`;
  const branch = seen.ok ? seen.value.branch : undefined;
  const pushed = !branch?.readAt ? undefined : !seen.ok || !seen.value.report ? `nothing pushed since it was started ${howLongAgo(worker.madeAt, now)}`
    : branch.since !== undefined ? `last push seen ${howLongAgo(branch.since, now)}` : "last push time unknown";
  return [`${CLOUD_MARK} ${worker.title}`, APP_NAMES[host.name], knownWorker(worker).id, worker.cloud?.waitingFor, step(worker, seen), progress, pushed, !worker.cloud?.waitingFor && link].filter(Boolean).join(" · ");
}

export const cloudStep = (worker: Worker, sight: CloudSight) => step(worker, readPushed(worker, sight));

function step(worker: Worker, seen: ReturnType<typeof readPushed>): string {
  const leaves = worker.cloud?.leaves;
  const stopping = leaves && `stop requested, ${stopStatus(leaves)}`;
  if (!seen.ok || !seen.value.branch.readAt) {
    const why = seen.ok ? "origin was not asked about its branch yet" : seen.reason;
    return [stopping, `progress unknown (${why})`].filter(Boolean).join(" · ");
  }
  if (stopping) return stopping;
  if (worker.state !== "started") return "is starting";
  if (worker.cloud?.question?.pending) return "answer pending, the next tick will retry";
  if (!seen.value.report) return worker.cloud?.secondChanceAt === undefined ? "not at work yet" : "not at work yet, and was told to begin";
  return stepOf(seen.value.report.state);
}

function stepOf(state: CloudState): string {
  switch (state.kind) {
    case "parked": return `asks: "${state.question.replace(/\s+/g, " ").trim()}"`;
    case "done": return "says that it is done, and the next tick checks it";
    case "working": return "working";
  }
}
