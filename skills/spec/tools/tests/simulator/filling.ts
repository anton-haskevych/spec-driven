import { prerequisitesSettled } from "./checks";
import * as fc from "fast-check";
import { hasArrived, neverArrived } from "../../crew/rules/cloud-arrivals";
import { stayAfter } from "../../crew/rules/cloud-places";
import { sameWork, type Crews, type Worker } from "../../crew/rules/crews";
import { cloudKinds, withCloud, type CloudEvent } from "./cloud-events";
import { BASE, laneOf } from "./cloud-world";
import { computer, type Computer } from "./computer";
import { PROJECT, type Phase } from "./plan";
import type { Playing } from "./play";

// A crew that keeps a number of workers in the cloud by itself, and what a person changes about that.

export type FillingEvent = CloudEvent
  | { what: "number"; crew: string; most: number }
  | { what: "limit is near" | "cloud refuses" | "setup works" }
  // Whoever is sent from now on never begins. The crew has the time to find that out.
  | { what: "setup breaks"; crew: string };

const crew = fc.constantFrom("crew-alpha", "crew-beta");
export const fillingEvents: fc.Arbitrary<FillingEvent[]> = fc.array(fc.oneof(
  ...cloudKinds,
  { weight: 10, arbitrary: fc.record({ what: fc.constant("number" as const), crew, most: fc.nat(3) }) },
  { weight: 3, arbitrary: fc.record({ what: fc.constantFrom("limit is near" as const, "cloud refuses" as const) }) },
  { weight: 4, arbitrary: fc.record({ what: fc.constant("setup breaks" as const), crew }) },
  { weight: 3, arbitrary: fc.record({ what: fc.constant("setup works" as const) }) },
), { minLength: 1, maxLength: 70, size: "max" });

export function crewsThatFill(numbers: { alpha?: number; beta?: number } = { alpha: 2, beta: 1 }): Computer {
  const world = computer();
  for (const phase of world.plan) if (phase.id === "3") phase.offCloud = true;
  for (const [spec, cloudWorkers] of Object.entries(numbers)) world.editRun(`crew-${spec}`, (run) => ({ ok: true, value: { ...run, cloudWorkers } }));
  return world;
}

// So many that some still wait when the first ones are gone.
export function withMorePhases(world: Computer): Computer {
  const like = world.plan.find(({ spec, id }) => spec === "alpha" && id === "2")!;
  for (const id of ["7", "8", "9", "10"]) {
    const phase = { ...like, id, group: `L${id}` };
    world.plan.push(phase);
    world.cloud.branches.set(laneOf(phase), BASE);
  }
  return world;
}

async function apply(world: Computer, event: FillingEvent): Promise<void> {
  const { cloud } = world;
  switch (event.what) {
    case "number": return void world.editRun(event.crew, (run) => ({ ok: true, value: { ...run, cloudWorkers: event.most } }));
    case "limit is near": cloud.isLimitNear = !cloud.isLimitNear; return;
    case "cloud refuses": cloud.refusesStarts = !cloud.refusesStarts; return;
    case "setup works": cloud.machines.setupFails = false; return;
    case "setup breaks":
      cloud.machines.setupFails = true;
      for (const seconds of [0, 960, 0, 960, 0]) {
        await withCloud.apply(world, { what: "wait", seconds });
        await withCloud.apply(world, { what: "whole tick", crew: event.crew });
      }
      return;
    case "whole tick": await withCloud.apply(world, event); return void world.violations.push(...unfilled(world, event.crew));
    default: return withCloud.apply(world, event);
  }
}

// After a tick that nobody disturbed: with room in the cloud, a phase nobody was on yet doesn't wait.
export function unfilled({ store, plan, cloud, origin, jobs, now }: Computer, crew: string): string[] {
  const crews = store.read(), run = crews.runs.find(({ id }) => id === crew)!, live = crews.workers.filter(({ state }) => ["starting", "uncertain", "started"].includes(state));
  const own = live.filter((worker) => worker.cloud && worker.run === crew).length;
  if (run.state !== "running" || cloud.isLimitNear || origin.offline || jobs.waiting().length || own >= (run.cloudWorkers ?? 0)) return [];
  // Which machines died is judged by what they really did. That a later one began, the crew knows once a round of this
  // computer saw its push, and every tick makes one before it chooses. Nobody has to bring it home first.
  // Read from the row and not by the crew's rule, or a rule by which nobody ever arrives would go unnoticed.
  const isHome = ({ cloud: run }: Worker) => run?.carried !== undefined || run?.stayed !== undefined || !!run?.returned?.length;
  const { dead, isPaused, tried } = cloud.trouble(now(), { begun: (row) => isHome(row) || cloud.isSeenPushing(row) });
  if (dead && (isPaused || tried.length)) return [];
  // It pushed too late for anybody to read it, so the crew can't know better.
  if (crews.workers.some((worker) => neverArrived(worker) && cloud.pushedAt(worker) !== undefined)) return [];
  // One was refused in this very tick, also one that a person moved there. The next one fills its place. An older start that
  // was closed as lost is no refusal: its place was free before this tick chose.
  if (crews.workers.some((worker) => worker.run === crew && worker.cloud && (worker.cloud.filled || (worker.state === "withdrawn" && worker.madeAt === now())) && worker.leftAt === now())) return [];
  const isFresh = (phase: Phase) => !crews.workers.some((worker) => sameWork(worker, { project: PROJECT, kind: "execute", spec: phase.spec, target: phase.id }))
    && !live.some(({ spec, target }) => spec === phase.spec && plan.find((each) => each.spec === spec && each.id === target)?.group === phase.group);
  const lost = plan.filter((phase) => phase.spec === run.spec && !phase.done && !phase.asked && !phase.offCloud && !phase.edits && isFresh(phase) && !isClaimed(crews, phase)
    && prerequisitesSettled(phase, plan, crews));
  return lost.length ? [`${crew} has ${own} of ${run.cloudWorkers} in the cloud and leaves ${lost.map(({ id }) => id).join(", ")} waiting`] : [];
}

const isClaimed = ({ claims }: Crews, phase: Phase) => claims.some((claim) => claim.spec === phase.spec && claim.phase === phase.id);

// What a rule said about each phase that came back is what became of it.
function wrong(world: Computer): string[] {
  const { workers } = world.store.read(), { reached } = world;
  for (const { id, session = "", madeAt } of workers.filter(neverArrived)) {
    if (world.cloud.stuck.has(session)) reached.add("a machine never came up, and its worker was closed");
    if (workers.some((later) => later.id !== id && later.cloud?.filled && later.madeAt > madeAt && hasArrived(later))) reached.add("the crew sent somebody again after one never began");
  }
  if (world.cloud.woken.size) reached.add("a message woke a worker that never began");
  for (const row of workers.filter(({ cloud }) => cloud?.filled)) {
    if (row.state === "withdrawn" && row.sentAt === undefined) reached.add("a start by itself was refused before it was sent");
    if (workers.some((later) => later !== row && sameWork(later, row) && later.madeAt >= row.madeAt && !later.cloud && stayAfter([row]))) reached.add("what the cloud didn't build goes on here");
  }
  return withCloud.wrong!(world);
}

export const withFilling: Playing<FillingEvent> = { ...withCloud, apply, wrong,
  calm(world) {
    const calm = withCloud.calm!(world);
    Object.assign(world.cloud, { isLimitNear: false, refusesStarts: false });
    world.cloud.machines.setupFails = false;
    return calm;
  } };

export const FILLING_MOMENTS = ["a crew sent a phase to the cloud by itself", "a start by itself was refused before it was sent",
  "what the cloud didn't build goes on here", "a machine never came up, and its worker was closed", "a message woke a worker that never began", "the crew sent somebody again after one never began"] as const;
