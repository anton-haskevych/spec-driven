import { existsSync } from "node:fs";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { isoTimestamp } from "../core/schedule";
import { resolveSpec } from "../core/spec-folders";
import { entryTasks } from "../plan/entry-tasks";
import type { PlanSource } from "../plan/read-plans";
import type { SessionRef } from "../runtime/sessions";
import type { LaunchReleased } from "./launch-released";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import type { WorkerReservation } from "./worker-ownership";

export interface ClosedLaunch {
  worker: ReservedWorker;
  session: SessionRef;
  projectDir: string;
  runner: Runner;
  now: Date;
  // The head close-out checked, for a folder that is already gone.
  publishedHead?: string;
  doneTasks?: string[];
}

function endHead(git: Git, { worker, runner, publishedHead }: ClosedLaunch): string | undefined {
  const { cwd, checkout } = reservationOf(worker);
  if (existsSync(cwd)) {
    const head = gitAt(cwd, runner).out(["rev-parse", "HEAD"]);
    return head.ok ? head.value : undefined;
  }
  if (publishedHead || !checkout) return publishedHead;
  const tip = git.out(["rev-parse", "--verify", "--quiet", "refs/remotes/origin/" + checkout.branch]);
  return tip.ok ? tip.value : undefined;
}

// First parent, because a merge of main also brings in commits that are not merges.
function ownCommits(git: Git, start: string | undefined, end: string | undefined): number | undefined {
  if (!start || !end) return;
  const count = git.out(["rev-list", "--count", "--first-parent", "--no-merges", start + ".." + end]);
  return count.ok && /^\d+$/.test(count.value) ? Number(count.value) : undefined;
}

export function buildLaunchReleased(closed: ClosedLaunch): LaunchReleased {
  const { worker, session, projectDir, runner, now, doneTasks } = closed;
  const { launchKey, target, run, cwd, source, checkout } = reservationOf(worker);
  const git = gitAt(projectDir, runner);
  const start = checkout?.head;
  const end = endHead(git, closed);
  const commits = ownCommits(git, start, end);
  return {
    schemaVersion: 1, launchKey, target, run, cwd, source, session: session.id,
    ...("backgroundId" in worker && worker.backgroundId && { backgroundId: worker.backgroundId }),
    ...(start && { startHead: start }), ...(end && { endHead: end }),
    ...(commits !== undefined && { ownCommits: commits }), ...(doneTasks && { doneTasks }),
    at: isoTimestamp(now),
  };
}

export function doneTaskIds(plans: PlanSource, projectDir: string, { kind, spec, id }: WorkerReservation["target"]): string[] | undefined {
  if (kind !== "execute") return;
  const joined = plans.joined(spec);
  if (joined) return joined.phases.find(p => p.id === id)?.tasks.flatMap(t => t.done ? [t.id] : []);
  const folder = resolveSpec(projectDir, spec);
  if (typeof folder === "string") return;
  const entry = plans.state(folder).phases.find(p => p.id === id)?.entry;
  return entry === undefined ? undefined : entryTasks(entry).flatMap((task, i) => task.done ? [id + "." + (i + 1)] : []);
}
