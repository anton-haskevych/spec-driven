import { existsSync } from "node:fs";
import { parseJson } from "../core/json";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { isOwner, ownerIn, ownerNow, processTable } from "../workspaces/process-owner";
import type { CrewStore } from "./actions/worker-row";
import { ownCommits, type foundInPlan } from "./finished-work";
import type { WorkerHost } from "../runtime/worker-host";
import type { LookAfterPorts } from "./actions/look-after";
import type { CrewObservation } from "./deps";
import type { CloudSight } from "./cloud-observer";
import type { Closing, Worker } from "./rules/crews";
import { hostIn, look, workerObserver, type Seen } from "./worker-observer";
import { knownWorker, startOf } from "./worker-identity";

// What the crew's actions ask about a worker, answered by its host, its folder and its board. What an answer means is
// decided elsewhere.

export interface WorkerWorld {
  deps: CrewObservation;
  store: Pick<CrewStore, "read"> & Partial<Pick<CrewStore, "change">>;
  // The main folder of the clone this worker belongs to. None when it is gone.
  folderOf(worker: Worker): string | undefined;
  // What the plan says of its phase, read in its own folder, or in the main one when that is gone.
  foundInPlan(worker: Worker, folder: string): ReturnType<typeof foundInPlan>;
  // What cloud workers pushed. Without it nobody can tell anything about them.
  sight?: CloudSight;
}

export type WorkerPorts = Omit<LookAfterPorts, "hostOf"> & {
  hostOf(worker: Worker): WorkerHost;
  // The last answer about each worker that was asked for.
  seen: ReadonlyMap<string, Seen>;
  // Whether it ended, asked again now, and whether that session is this worker's. A short id can be used again.
  stillEnded(worker: Worker): Promise<boolean>;
};

export function workerPorts(world: WorkerWorld): WorkerPorts {
  const { deps, store } = world;
  const hostOf = (worker: Worker) => hostIn(world.deps, worker, world.sight, store.change, () => deps.now().getTime());
  return {
    ...workerObserver(world),
    get me() { return thisProcess(deps.runner); },
    isGone: (sender) => isGone(sender, deps.runner),
    now: () => deps.now().getTime(),
    crews: () => store.read(),
    hostOf,
    known: knownWorker,
    measure: (worker) => measure(world, worker),
    async lateSession(worker) {
      if (worker.sentAt === undefined || worker.cwd === undefined) return undefined;
      const found = await hostOf(worker).find(startOf(worker), true);
      return found.kind === "found" ? found.worker.id : undefined;
    },
  };
}

export async function measure(world: WorkerWorld, worker: Worker): Promise<Closing> {
  const { deps, folderOf, foundInPlan } = world;
  const { kind, enteredAt, claimedAt, launch } = worker;
  const folder = folderOf(worker);
  const seen = await look(world, worker);
  const endHead = endOf(worker, folder, deps.runner);
  const own = folder === undefined ? undefined : ownCommits(gitAt(folder, deps.runner), launch?.head, endHead);
  const board = worker.cwd !== undefined && existsSync(worker.cwd) ? worker.cwd : folder;
  const found = board === undefined ? undefined : foundInPlan(worker, board);
  const toldToStop = kind === "execute" && seen.followedUp && enteredAt === undefined && claimedAt === undefined;
  return { ...(endHead && { endHead }), ...(own !== undefined && { ownCommits: own }), ...found, ...(toldToStop && { stoodDown: true as const }) };
}

// Where its commits end. The branch outlives the folder and can hold commits that were never pushed.
function endOf({ cwd, branch }: Worker, folder: string | undefined, runner: Runner): string | undefined {
  const there = cwd !== undefined && existsSync(cwd) ? gitAt(cwd, runner).out(["rev-parse", "HEAD"]) : undefined;
  if (there?.ok) return there.value;
  if (folder === undefined || branch === undefined) return undefined;
  for (const place of ["heads/", "remotes/origin/"]) {
    const tip = gitAt(folder, runner).out(["rev-parse", "--verify", "--quiet", "refs/" + place + branch]);
    if (tip.ok) return tip.value;
  }
  return undefined;
}

let self: string | undefined;

// Worked out once: a later look finds other processes beside this one, and it would no longer know itself.
export function thisProcess(runner: Runner): string {
  if (self !== undefined) return self;
  const rows = processTable(runner);
  const own = rows && ownerIn(rows);
  if (!own) throw Error("the process list can't be read, so nothing can be sent");
  return self = JSON.stringify(own);
}

// Nobody who can still write a row left text that can't be read, and whoever is named in none is not there to ask.
export function isGone(sender: string, runner: Runner): boolean {
  const owner = parseJson(sender);
  return !isOwner(owner) || ownerNow(owner, runner).kind === "abandoned";
}
