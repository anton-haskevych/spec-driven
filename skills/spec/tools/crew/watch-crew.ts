import type { Result } from "../core/result";
import { newestEvent } from "../hub/events";
import type { Upkeep } from "../sync/keep-current";
import { cloudSight } from "./cloud-sight";
import { factsOf, type CrewFacts } from "./crew-facts";
import type { CrewDeps } from "./deps";
import { filesStamp } from "./file-stamps";
import { factsHere, lookIn, scopeOfLook, sessionsHere, withOwnStarts, type LastLook } from "./last-look";
import type { ProjectCrews } from "./project-crews";
import { cloudNews } from "./rules/cloud-times";
import { freeSlots } from "./rules/slots";
import { occupies, type Worker } from "./rules/crews";
import type { Watch, Workers } from "./wait-loop";
import { sharedWatch, type SharedWatch } from "./wait-shared";
import { changeReason } from "./wait-state";
import type { WatchedWorker } from "./watched-workers";
import { knownWorker } from "./worker-identity";
import { workerObserver, type Seen } from "./worker-observer";

// Compares what is true now with a crew's last look. Whoever finds a difference looks again as a whole.

const NOT_LOOKED = "This crew has not looked at its work yet. Run crew tick";
// After this long a start or a message that got no answer can be settled.
const ANSWERED_BY_MS = 2 * 60_000;

export interface CrewWatch extends Watch, Workers {
  stamp(): string;
  // Nobody has looked at this crew's work yet, so there is nothing to compare with.
  isNew(): boolean;
}

export function watchCrew(crews: ProjectCrews, id: string, deps: CrewDeps, upkeep: Result<Upkeep>, isCloudHeld: (facts: CrewFacts) => boolean): CrewWatch {
  const { hub, store } = crews;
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
  const now = () => factsOf(crews, id), sight = cloudSight(hub, deps.runner);
  function pushedSince(facts: CrewFacts, { at, cloudReadAt, tips }: LastLook): string | undefined {
    for (const worker of atWork(facts).filter(({ cloud }) => cloud)) {
      const branch = sight.branch(worker), tip = tips.get(worker.id);
      const news = branch.ok ? cloudNews(worker, branch.value, { at, now: deps.now().getTime(), ...(cloudReadAt !== undefined && { readAt: cloudReadAt }), ...(tip !== undefined && { tip }) }) : undefined;
      if (news) return news;
    }
    return undefined;
  }

  return {
    isNew: () => lookIn(now().notes.seen) === undefined,
    get handled() { return current(now()).look.needs; },
    renew: reader.renew,
    read: () => reader.read(atWork(now())),
    stamp() {
      const facts = now();
      const { shared } = current(facts);
      const news = newestEvent(hub);
      return [filesStamp(atWork(facts)), news.ok ? news.value : "", facts.notes.told, shared.stamp()].join("\n");
    },
    local() {
      const facts = now();
      const { shared } = current(facts);
      const here = factsHere(facts, last!.look.specs);
      last = { shared, look: withOwnStarts(last!.look, facts, here) };
      const { look } = last;
      if (look.slotsFree !== undefined && freeSlots(store.read()).length > look.slotsFree) return "A slot is free again";
      if (look.unanswered && deps.now().getTime() - look.at > ANSWERED_BY_MS) return "A start without an answer can be settled now";
      if (look.cloudHeld && !isCloudHeld(facts)) return "New workers can go to the cloud again";
      return changeReason(look.here, here) ?? shared.change() ?? pushedSince(facts, look);
    },
    remote: () => current(now()).shared.sync(),
  };
}

const atWork = ({ run, crews }: CrewFacts) => crews.workers.filter((worker) => worker.run === run.id && occupies(worker) && worker.session !== undefined);

// A host with a list is read every time. The others answer slowly, so their answers are kept until `renew` asks for new ones.
function workerReader({ store, hub }: ProjectCrews, deps: CrewDeps) {
  const kept = new Map<string, Seen>();
  return {
    renew: () => kept.clear(),
    async read(workers: readonly Worker[]): Promise<WatchedWorker[]> {
      // It only looks, so nobody asks what a worker made.
      const ports = workerObserver({ deps, store, sight: cloudSight(hub, deps.runner) });
      return Promise.all(workers.map(async (worker) => {
        if (!kept.has(worker.id)) await ports.liveness(worker);
        const seen = kept.get(worker.id) ?? ports.seen.get(worker.id)!;
        if (!ports.listsNow(worker)) kept.set(worker.id, seen);
        return watchedWorker(worker, seen);
      }));
    },
  };
}

export function watchedWorker(worker: Worker, seen: Seen): WatchedWorker {
  const named = { id: knownWorker(worker).id, title: worker.title };
  const waitingFor = worker.cloud?.waitingFor;
  if (waitingFor) return { ...named, waitingFor, liveness: { kind: "running" } };
  return worker.cloud ? { ...named, liveness: seen.liveness } : { ...named, ...seen };
}

export function watchedOnTick(workers: readonly Worker[], seen: ReadonlyMap<string, Seen>) {
  return workers.flatMap(worker => {
    if (!occupies(worker) || !worker.session) return [];
    const reading = seen.get(worker.id);
    return reading || worker.cloud?.waitingFor ? [watchedWorker(worker, reading ?? { liveness: { kind: "running" } })] : [];
  });
}
