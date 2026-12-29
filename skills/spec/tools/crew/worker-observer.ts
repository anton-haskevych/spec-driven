import type { HostFacts, Liveness } from "../runtime/liveness";
import type { HostKey, HostReading, HostSnapshot, KnownWorker, WorkerHost } from "../runtime/worker-host";
import type { CrewStore } from "./actions/worker-row";
import type { CrewDeps, CrewObservation } from "./deps";
import { observedCloud, type CloudSight } from "./cloud-observer";
import { blindness, distrusted } from "./gather-liveness";
import { livenessOfWorker } from "./worker-liveness";
import { hostKey, occupies, type Worker } from "./rules/crews";
import { knownWorker } from "./worker-identity";

// What its host said about a worker, as far as somebody may have to act on it.
export type Seen = { liveness: Liveness } & Pick<HostReading, "waitingFor" | "turnEnded">;

interface Observation {
  deps: CrewObservation;
  sight?: CloudSight;
  store: Pick<CrewStore, "read">;
}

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

export async function look(world: Observation, worker: Worker, lists: ClaudeLists = new Map()): Promise<HostReading> {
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
