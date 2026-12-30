import type { Choice } from "../../crew/actions/tick";
import { cloudLimit, refillDestination } from "../../crew/rules/refill";
import type { CrewStore } from "../../crew/actions/worker-row";
import { closedWork } from "../../crew/closed-work";
import { firstPicks, type Pick as Work } from "../../crew/pick";
import { doubtAboutCloud } from "../../crew/rules/cloud-arrivals";
import { placing, startOrder, stayAfter, type Room } from "../../crew/rules/cloud-places";
import { ofCrewInCloud, phasesOnSlots, type Crews, type CrewRun } from "../../crew/rules/crews";
import type { CloudWorld } from "./cloud-world";
import { PROJECT, queueOf, titleOf, type Phase } from "./plan";

interface Filling {
  plan: readonly Phase[];
  store: CrewStore;
  cloud: Pick<CloudWorld, "isLimitNear" | "isSeenPushing">;
  // As they were before the board was read.
  crews: Crews;
  run: CrewRun;
  moves: readonly Choice[];
  now(): number;
  hostHere(): Choice["host"];
}

// What a crew with a number of cloud workers starts, by the real rules, as commands/crew/crew-board.ts asks them. What a
// person stopped is on nobody's list, and what they moved starts before.
export function* fillingChoices({ plan, store, cloud, crews, run, moves, now: clock, hostHere }: Filling): Generator<Choice> {
  const { stoodDown, movesToCloud } = closedWork({ ok: true, value: crews.workers }, []);
  const isTheirs = (work: Work) => stoodDown(work) !== undefined || movesToCloud(work) !== undefined;
  const stayOf = ({ spec, phase }: Work) => plan.some((each) => each.spec === spec && each.id === phase && (each.offCloud || (each.work ?? "code") !== "code")) ? { why: "the cloud doesn't take it" }
    : stayAfter(crews.workers.filter((worker) => worker.kind === "execute" && worker.spec === spec && worker.target === phase));
  const room = (now: Crews): Room => {
    const own = now.runs.find(({ id }) => id === run.id)!;
    const most = doubtAboutCloud(now.workers, clock(), cloud.isSeenPushing)?.room ?? Infinity;
    return { here: Math.max(0, own.workers - phasesOnSlots(now, own)), cloud: cloud.isLimitNear ? 0 : Math.min(most, Math.max(0, cloudLimit(own) - ofCrewInCloud(now, own))) };
  };
  const first = room(crews), places = placing({ ...first, cloud: Math.max(0, first.cloud - moves.length) }, stayOf);
  const queue = queueOf(plan, crews, run, { ...places, fits: (work) => !isTheirs(work) && places.fits(work) });
  yield* moves;
  const binding = refillDestination(run);
  for (const { work: { spec, phase }, place } of startOrder(firstPicks(queue, places.hasRoom), queue, places, () => room(store.read())))
    yield { project: PROJECT, spec, kind: "execute", target: phase, title: titleOf({ spec, id: phase }), host: place === "here" ? hostHere() : binding?.host ?? "claude",
      ...(place === "cloud" && { cloud: "filled" as const, ...(binding && { profile: { home: binding.home } }) }) };
}
