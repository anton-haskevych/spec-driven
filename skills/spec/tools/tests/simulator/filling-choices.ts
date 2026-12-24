import type { Choice } from "../../crew/actions/tick";
import type { CrewStore } from "../../crew/actions/worker-row";
import { closedWork } from "../../crew/closed-work";
import { firstPicks, type Pick as Work } from "../../crew/pick";
import { placing, startOrder, stayAfter, type Room } from "../../crew/rules/cloud-places";
import { ofCrewInCloud, phasesOnSlots, type Crews, type CrewRun } from "../../crew/rules/crews";
import type { CloudWorld } from "./cloud-world";
import { PROJECT, queueOf, titleOf, type Phase } from "./plan";

interface Filling {
  plan: readonly Phase[];
  store: CrewStore;
  cloud: Pick<CloudWorld, "isLimitNear">;
  // As they were before the board was read.
  crews: Crews;
  run: CrewRun;
  moves: readonly Choice[];
  hostHere(): Choice["host"];
}

// What a crew with a number of cloud workers starts, by the real rules, as commands/crew/crew-board.ts asks them. What a
// person stopped is on nobody's list, and what they moved starts before.
export function* fillingChoices({ plan, store, cloud, crews, run, moves, hostHere }: Filling): Generator<Choice> {
  const spec = run.spec!, { stoodDown, movesToCloud } = closedWork({ ok: true, value: crews.workers }, []);
  const isTheirs = (work: Work) => stoodDown(work) !== undefined || movesToCloud(work) !== undefined;
  const stayOf = ({ phase }: Pick<Work, "phase">) => plan.find((each) => each.spec === spec && each.id === phase)?.offCloud ? { why: "its file says cloud: false" }
    : stayAfter(crews.workers.filter((worker) => worker.kind === "execute" && worker.spec === spec && worker.target === phase));
  const room = (now: Crews): Room => {
    const own = now.runs.find(({ id }) => id === run.id)!;
    return { here: Math.max(0, own.workers - phasesOnSlots(now, own)), cloud: cloud.isLimitNear ? 0 : Math.max(0, (own.cloudWorkers ?? 0) - ofCrewInCloud(now, own)) };
  };
  const first = room(crews), places = placing({ ...first, cloud: Math.max(0, first.cloud - moves.length) }, stayOf);
  const queue = queueOf(plan, crews, run, { ...places, fits: (work) => !isTheirs(work) && places.fits(work) });
  yield* moves;
  for (const { work: { phase }, place } of startOrder(firstPicks(queue, places.hasRoom), queue, places, () => room(store.read())))
    yield { project: PROJECT, spec, kind: "execute", target: phase, title: titleOf({ spec, id: phase }), host: place === "here" ? hostHere() : "claude", ...(place === "cloud" && { cloud: "filled" as const }) };
}
