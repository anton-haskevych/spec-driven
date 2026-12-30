import { cloudLaunch } from "../../crew/actions/launch-cloud";
import type { LaunchPorts } from "../../crew/actions/launch";
import type { CrewStore } from "../../crew/actions/worker-row";
import { doubtAboutCloud } from "../../crew/rules/cloud-arrivals";
import { clashWith, fullCloud, nameOf, occupies, type Crews, type Worker } from "../../crew/rules/crews";
import { laneOf, type CloudWorld } from "./cloud-world";
import { editsIn, folderOf, wanted, type Phase } from "./plan";
import type { Process } from "./processes";

interface Around {
  cloud: CloudWorld;
  plan: readonly Phase[];
  store: CrewStore;
  now(): number;
  isOffline(): boolean;
  claimFor(worker: Pick<Worker, "session" | "cwd">, phase: Phase): boolean;
}

// As commands/crew/crew-board.ts asks it: by those that were made before this one.
const isHeld = ({ workers }: Crews, { madeAt }: Worker, now: number, cloud: CloudWorld) => doubtAboutCloud(workers.filter((other) => other.madeAt <= madeAt), now, cloud.isSeenPushing)?.room === 0;

const NO_ANSWER = { ok: false, reason: "origin didn't answer" } as const;

// What a launch does for a worker in the cloud before it starts. An answer that gets lost did its work all the same.
export function cloudPlaces(self: Process, { cloud, plan, store, now, isOffline, claimFor }: Around): Pick<LaunchPorts, "place" | "request"> {
  const atOrigin = async <T>(call: string, work: () => T) => {
    const luck = await self.outside(call);
    if (luck === "refused" || isOffline()) return undefined;
    const answer = work();
    return luck === "good" ? answer : undefined;
  };
  return cloudLaunch({
    async folder(worker) {
      const cwd = folderOf(plan, worker);
      if (await self.outside(`place ${worker.title} for the cloud`) !== "good") return { ok: false, reason: "its folder can't be made" };
      const against = editsIn(plan, cwd) ? "its folder has edits" : clashWith(store.read(), { ...worker, cwd });
      return against ? { ok: false, reason: against } : { ok: true, value: { cwd, branch: laneOf(cloud.phaseOf(worker)) } };
    },
    async objection(worker) {
      await self.outside("read the board again");
      const crews = store.read(), run = crews.runs.find(({ id }) => id === worker.run)!;
      cloud.overWhenAsked.set(worker.id, new Set(crews.workers.filter((row) => !occupies(row)).map(({ id }) => id)));
      const others = { ...crews, workers: crews.workers.filter(({ id }) => id !== worker.id) };
      const isClaimed = crews.claims.some(({ spec, phase }) => spec === worker.spec && phase === worker.target);
      const lower = worker.cloud?.filled ? cloud.isLimitNear ? "the limit is near" : isHeld(others, worker, now(), cloud) ? "one before it never began there" : fullCloud(crews, run, 0) : undefined;
      if (lower) return lower;
      return !isClaimed && wanted(plan, others, run).some(w => w.spec === worker.spec && w.phase === worker.target) ? undefined : `${nameOf(worker)} is not free any more`;
    },
    claim: async (worker) => await atOrigin(`claim ${worker.title}`, () => claimFor(worker, cloud.phaseOf(worker))) ? { ok: true, value: undefined } : NO_ANSWER,
    async publish(worker) {
      const base = await atOrigin(`publish the branch of ${worker.title}`, () => cloud.prepare(worker));
      return base === undefined ? NO_ANSWER : { ok: true, value: base };
    },
    brief: async ({ title, cwd = "" }) => ({ ok: true, value: { title, cwd, prompt: title } }),
    async cut(_, { branch, base }) {
      return await atOrigin(`make ${branch}`, () => cloud.branches.set(branch, base)) ? { ok: true, value: undefined } : NO_ANSWER;
    },
  }, now);
}
