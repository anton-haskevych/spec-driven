import { existsSync } from "node:fs";
import { parseJson } from "../core/json";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import type { HostFacts, Liveness } from "../runtime/liveness";
import type { HostKey, HostReading, HostSnapshot, KnownWorker, WorkerHost } from "../runtime/worker-host";
import { isOwner, ownerIn, ownerNow, processTable } from "../workspaces/process-owner";
import type { ClosePorts } from "./actions/close";
import { startOf, type LaunchPorts } from "./actions/launch";
import type { MessagePorts } from "./actions/message";
import type { CrewStore } from "./actions/worker-row";
import { assignmentLine } from "./brief";
import { ownCommits } from "./finished-work";
import type { CrewDeps, CrewObservation } from "./deps";
import { observedCloud, type CloudSight } from "./cloud-observer";
import { blindness, distrusted } from "./gather-liveness";
import { traitsOf } from "./host-traits";
import { hostKey, occupies, type Closing, type Worker } from "./rules/crews";
import { livenessOfWorker } from "./worker-liveness";

// What the crew's actions ask about a worker, answered by its host, its folder and its board. What an answer means is
// decided elsewhere.

export interface WorkerWorld {
  deps: CrewObservation;
  store: Pick<CrewStore, "read"> & Partial<Pick<CrewStore, "change">>;
  // The main folder of the clone this worker belongs to. None when it is gone.
  folderOf(worker: Worker): string | undefined;
  // Which tasks of its phase are done, read in its own folder, or in the main one when that is gone.
  doneTasks(worker: Worker, folder: string): string[] | undefined;
  // What cloud workers pushed. Without it nobody can tell anything about them.
  sight?: CloudSight;
}

// What its host said about a worker, as far as somebody may have to act on it.
export type Seen = { liveness: Liveness } & Pick<HostReading, "waitingFor" | "turnEnded">;

export type WorkerPorts = Pick<LaunchPorts, "me" | "isGone"> & ClosePorts & Omit<MessagePorts, "hostOf"> & {
  hostOf(worker: Worker): WorkerHost;
  // The last answer about each worker that was asked for.
  seen: ReadonlyMap<string, Seen>;
  // Whether it ended, asked again now, and whether that session is this worker's. A short id can be used again.
  stillEnded(worker: Worker): Promise<boolean>;
};

type Observation = Pick<WorkerWorld, "deps" | "sight"> & { store: Pick<CrewStore, "read"> };

// For one pass: Claude's list is read once and again before anybody is given up.
export function workerObserver(world: Observation) {
  const { deps, store } = world;
  const seen = new Map<string, Seen>();
  const lists: ClaudeLists = new Map();
  const listsNow = (worker: Worker) => !!hostIn(deps, worker, world.sight).listNow;
  async function judge(worker: Worker): Promise<HostReading & { liveness: Liveness }> {
    const reading = await look(world, worker, lists);
    return { ...reading, liveness: livenessOfWorker(worker, reading, store.read().claims, deps.now().getTime()) };
  }
  return {
    listsNow,
    seen,
    async liveness(worker: Worker) {
      let now = await judge(worker);
      if (now.liveness.kind === "ended" && listsNow(worker) && occupies(worker)) {
        lists.clear();
        now = await judge(worker);
      }
      const { liveness, waitingFor, turnEnded } = now;
      seen.set(worker.id, { liveness, ...(waitingFor && { waitingFor }), ...(turnEnded && { turnEnded }) });
      return liveness;
    },
    async stillEnded(worker: Worker) {
      lists.clear();
      const { liveness, title, cwd } = await judge(worker);
      return liveness.kind === "ended" && title === worker.title && cwd === worker.cwd;
    },
  };
}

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

// A person can have several Claude folders. Asked in the wrong one, every worker would look ended.
export function hostIn({ hosts, claudeHome, claudeAt, cloudAt }: Pick<CrewDeps, "hosts" | "claudeHome" | "claudeAt" | "cloudAt">, worker: Worker, sight?: CloudSight, change?: CrewStore["change"], now?: () => number): WorkerHost {
  const key = hostKey(worker), home = worker.cloud?.profile?.home ?? worker.launch?.home;
  const inAnother = <T>(at?: (home: string) => T) => home !== undefined && home !== claudeHome ? at?.(home) : undefined;
  switch (key) {
    case "claude": return inAnother(claudeAt) ?? hosts.claude;
    case "codex": return hosts.codex;
    case "codex-cloud": {
      const native = hosts[key];
      return observedCloud(home && native.forHome ? native.forHome(home) : native, worker, sight, change, now);
    }
    case "claude-cloud": return observedCloud(inAnother(cloudAt) ?? hosts[key], worker, sight);
  }
}

const NO_ANSWER: Record<HostKey, HostFacts> = {
  claude: { runtime: "claude", job: { unread: "no answer from Claude" }, process: { unread: "no answer from Claude" }, justSent: false },
  codex: { runtime: "codex", turn: { unread: "no answer from Codex" } },
  "codex-cloud": { runtime: "codex-cloud", pushes: { unread: "no answer from Codex Cloud" } },
  "claude-cloud": { runtime: "claude-cloud", pushes: { unread: "no answer from Claude's cloud" } },
};

type ClaudeLists = Map<WorkerHost, HostSnapshot>;

async function look(world: Observation, worker: Worker, lists: ClaudeLists = new Map()): Promise<HostReading> {
  return lookAt(world.deps, hostIn(world.deps, worker, world.sight), knownWorker(worker), lists);
}

// One session of a host, whoever keeps a row about it.
export async function lookAt(deps: Pick<CrewDeps, "hosts" | "env">, host: WorkerHost, known: KnownWorker, lists: ClaudeLists = new Map()): Promise<HostReading> {
  if (host.listNow) {
    const claude = lists.get(host) ?? host.listNow();
    lists.set(host, claude);
    const blind = host === deps.hosts.claude ? blindness(claude, deps) : undefined;
    return (blind ? distrusted(claude, blind) : claude).of(known.id);
  }
  const [reading] = await host.list([known]);
  return reading ?? { id: known.id, facts: NO_ANSWER[host.name] };
}

export function knownWorker(worker: Worker): KnownWorker {
  const { id, kind, spec, target, title, cwd = "", launch = {}, turn, shutdown, digest, session = "" } = worker;
  const { shortIds, assignedBy } = traitsOf(worker);
  const known = { id: shortIds ? session.split("-")[0]! : session, title };
  if (!assignedBy || turn === undefined) return known;
  return { ...known, assignment: {
    source: assignedBy, cwd, firstTurn: turn, revision: launch.revision ?? "", launchKey: id, ...(shutdown !== undefined && { shutdown }),
    words: [kind, spec, target, ...(launch.hold ? ["hold"] : [])],
    headline: assignmentLine({ spec, target: kind === "execute" ? { phase: target } : { group: target }, tree: cwd }),
    accepts: (sent) => digest === undefined || digest === sent,
  } };
}

export async function measure(world: WorkerWorld, worker: Worker): Promise<Closing> {
  const { deps, folderOf, doneTasks } = world;
  const { kind, enteredAt, claimedAt, launch } = worker;
  const folder = folderOf(worker);
  const seen = await look(world, worker);
  const endHead = endOf(worker, folder, deps.runner);
  const own = folder === undefined ? undefined : ownCommits(gitAt(folder, deps.runner), launch?.head, endHead);
  const board = worker.cwd !== undefined && existsSync(worker.cwd) ? worker.cwd : folder;
  const done = board === undefined ? undefined : doneTasks(worker, board);
  const toldToStop = kind === "execute" && seen.followedUp && enteredAt === undefined && claimedAt === undefined;
  return { ...(endHead && { endHead }), ...(own !== undefined && { ownCommits: own }), ...(done && { doneTasks: done }), ...(toldToStop && { stoodDown: true as const }) };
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
