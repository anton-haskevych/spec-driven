import { stateDirIn } from "../core/git";
import type { Result } from "../core/result";
import { newestEvent } from "../hub/events";
import type { Upkeep } from "../sync/keep-current";
import { activeEdit } from "../workspaces/edit-marker";
import { factsOf, type CrewFacts } from "./crew-facts";
import type { CrewDeps } from "./deps";
import { filesStamp } from "./file-stamps";
import { factsHere, lookIn, scopeOfLook, sessionsHere, withOwnStarts, type LastLook } from "./last-look";
import type { ProjectCrews } from "./project-crews";
import { freeSlots } from "./rules/slots";
import { occupies, type Worker } from "./rules/crews";
import type { Watch, Workers } from "./wait-loop";
import { sharedWatch, type SharedWatch } from "./wait-shared";
import { changeReason } from "./wait-state";
import type { WatchedWorker } from "./watched-workers";
import { knownWorker, workerPorts, type Seen } from "./worker-ports";

// Compares what is true now with a crew's last look. Whoever finds a difference looks again as a whole.

const NOT_LOOKED = "This crew has not looked at its work yet. Run crew tick";
// After this long a start or a message that got no answer can be settled.
const ANSWERED_BY_MS = 2 * 60_000;

export interface CrewWatch extends Watch, Workers {
  stamp(): string;
  // Nobody has looked at this crew's work yet, so there is nothing to compare with.
  isNew(): boolean;
}

export function watchCrew(crews: ProjectCrews, id: string, deps: CrewDeps, upkeep: Result<Upkeep>): CrewWatch {
  const { hub, store, commonDir } = crews;
  const reader = workerReader(crews, deps);
  let text: string | undefined;
  let last: { look: LastLook; shared: SharedWatch } | undefined;

  // Another look can be saved while somebody watches. Then that one counts.
  function current(facts: CrewFacts): { look: LastLook; shared: SharedWatch } {
    if (last && facts.notes.seen === text) return last;
    const look = lookIn(facts.notes.seen);
    if (!look) throw Error(NOT_LOOKED);
    text = facts.notes.seen;
    return last = { look, shared: sharedWatch(upkeep, scopeOfLook(look, facts), look, sessionsHere(facts.crews, facts.run.project)) };
  }
  const now = () => factsOf(crews, id);

  return {
    isNew: () => lookIn(now().notes.seen) === undefined,
    get handled() { return current(now()).look.needs; },
    renew: reader.renew,
    read: () => reader.read(atWork(now())),
    stamp() {
      const facts = now();
      const { look, shared } = current(facts);
      const news = newestEvent(hub);
      return [filesStamp(commonDir, atWork(facts), look.specs), news.ok ? news.value : "", facts.notes.told, shared.stamp()].join("\n");
    },
    local() {
      const facts = now();
      const { shared } = current(facts);
      const here = factsHere(facts, last!.look.specs, commonDir);
      last = { shared, look: withOwnStarts(last!.look, facts, here) };
      const { look } = last;
      const edited = [...look.edits].some(([name, fingerprint]) => activeEdit(stateDirIn(commonDir), name)?.fingerprint !== fingerprint);
      if (edited) return "Board edit changed";
      if (look.slotsFree !== undefined && freeSlots(store.read()).length > look.slotsFree) return "A slot is free again";
      if (look.unanswered && deps.now().getTime() - look.at > ANSWERED_BY_MS) return "A start without an answer can be settled now";
      return changeReason(look.here, here) ?? shared.change();
    },
    remote: () => current(now()).shared.sync(),
  };
}

const atWork = ({ run, crews }: CrewFacts) => crews.workers.filter((worker) => worker.run === run.id && occupies(worker) && worker.session !== undefined);

// Claude is read every time. Codex answers slowly, so its answers are kept until `renew` asks for new ones.
function workerReader({ store }: ProjectCrews, deps: CrewDeps) {
  const kept = new Map<string, Seen>();
  return {
    renew: () => kept.clear(),
    async read(workers: readonly Worker[]): Promise<WatchedWorker[]> {
      // It only looks, so nobody asks what a worker made.
      const ports = workerPorts({ deps, store, folderOf: () => undefined, doneTasks: () => undefined });
      return Promise.all(workers.map(async (worker) => {
        if (!kept.has(worker.id)) await ports.liveness(worker);
        const seen = kept.get(worker.id) ?? ports.seen.get(worker.id)!;
        if (worker.host === "codex") kept.set(worker.id, seen);
        return watchedWorker(worker, seen);
      }));
    },
  };
}

export const watchedWorker = (worker: Worker, seen: Seen): WatchedWorker => ({ ...seen, id: knownWorker(worker).id, title: worker.title });
