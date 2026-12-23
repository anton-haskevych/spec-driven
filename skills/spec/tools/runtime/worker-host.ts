import type { WorkerHandle } from "../crew/worker-ownership";
import type { ClaudeFacts, CodexFacts } from "./liveness";
import type { RuntimeId } from "./sessions";

// What one host knows about one session. A failed read says so in its facts. Whether the worker runs is livenessOf's
// answer, and which claim it holds is something no host can know.
export interface HostReading {
  // How crew records name it: the short id of a Claude session, or codex-<thread>.
  id: string;
  facts: ClaudeFacts | CodexFacts;
  sessionId?: string;
  title?: string;
  cwd?: string;
  createdAt?: string;
  changedAt?: string;
  // Opened by a person, not started in the background.
  tab?: true;
  // A dialog that only a person can answer.
  waitingFor?: string;
  // It stopped at the end of a turn and nothing it started can wake it.
  turnEnded?: true;
  // Somebody wrote to it after its first message.
  followedUp?: true;
}

// One look at everything a host lists.
export interface HostSnapshot {
  // Also for an id that is not listed: then the facts say that nothing was found, or why that is unknown.
  of(id: string): HostReading;
  listed: readonly HostReading[];
  // Something is missing from the list and nobody can say whose it is.
  incomplete?: string;
}

// Without a handle only the thread itself can answer: its reservation is gone.
export interface KnownWorker {
  id: string;
  title: string;
  handle?: WorkerHandle;
}

// Everything the crew does to workers of one host. It knows nothing of crews, claims or reservations.
export interface WorkerHost {
  readonly name: RuntimeId;
  // One reading per known worker, in the same order.
  list(known: readonly KnownWorker[]): Promise<HostReading[]>;
  // For a decision under a lock. Only a host that answers at once has it.
  listNow?(): HostSnapshot;
}

export type WorkerHosts = Record<RuntimeId, WorkerHost>;
