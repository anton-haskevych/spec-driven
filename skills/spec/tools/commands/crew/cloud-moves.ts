import { inScope } from "../../crew/scope";
import { placing } from "../../crew/rules/cloud-places";
import { cloudLimit, refillDestination } from "../../crew/rules/refill";
import type { CloudDestination } from "../../crew/rules/cloud-destination";
import { ofCrewInCloud, type CrewRun, type Worker } from "../../crew/rules/crews";
import { refillProblem, roomInCloud, whyHere } from "./cloud-filling";
import { selectWork } from "./tick-selection";
import type { ClosedWork, Moving } from "../../crew/closed-work";
import type { Pick } from "../../crew/pick";
import type { Hub } from "../../hub/open";

export type MovePick = Pick & { move: Moving };

export async function initialPicks(asked: Parameters<typeof selectWork>[0], run: CrewRun, workers: readonly Worker[], hub: Hub, refresh?: (where: CloudDestination) => Promise<void>) {
  const { closed, scope, world, deps, slots } = asked;
  const moves = asked.paused ? { picks: [], waits: [] } : movesNow(closed, ({ spec }) => inScope(spec, scope),
    target => selectWork({ ...asked, target, exceptional: true, slots: 1 }));
  const legacy = { host: "claude", home: deps.claudeHome } as const;
  const reserved = moves.picks.map(p => p.move.worker.moveToCloud?.destination ?? legacy);
  const openings = cloudLimit(run) - ofCrewInCloud({ workers }, run) - reserved.length;
  const stays = whyHere(world, closed, workers);
  const problem = refillProblem(run, deps);
  if (!problem && refresh && !asked.paused && openings > 0) {
    const demand = placing({ here: 0, cloud: 1 }, stays);
    if (selectWork({ ...asked, places: demand }).picks.length) await refresh(refillDestination(run) ?? legacy);
  }
  const cloud = roomInCloud(workers, run, deps, hub, reserved);
  const room = cloudLimit(run) || problem ? placing({ here: slots, cloud: cloud.free }, stays) : undefined;
  const places = room && problem ? { ...room, fits: (work: Pick) => !!stays(work) && room.fits(work) } : room;
  return { moves, places, cloud, result: selectWork({ ...asked, ...(places && { places }) }) };
}

type Select = (work: Pick) => { picks: readonly Pick[]; reasons: readonly string[] };

function movesNow({ again, movesToCloud }: Moves, isOurs: (work: Pick) => boolean, select: Select): { picks: MovePick[]; waits: string[] } {
  const picks: MovePick[] = [], waits: string[] = [];
  for (const work of again.filter(isOurs)) {
    const moving = movesToCloud(work);
    if (!moving) continue;
    const saved = moving.worker.moveToCloud;
    if (saved && "destination" in saved && (!saved.destination?.home || !["claude", "codex"].includes(saved.destination.host)))
      waits.push(`Needs you: ${work.spec} ${work.phase} has an unreadable cloud destination. Nothing was sent.`);
    else if (moving.isHeld) waits.push(heldLine(work));
    else {
      const selected = select(work);
      picks.push(...selected.picks.map(pick => ({ ...pick, move: moving })));
      waits.push(...selected.reasons);
    }
  }
  return { picks, waits };
}

export function heldLine({ spec, phase }: Pick): string {
  const command = `crew launch execute ${spec} ${phase}`;
  return `Needs you: ${spec} ${phase} runs nowhere. It was moved to the cloud, and its start there came to nothing. There again: ${command} --cloud · here: ${command}`;
}

type Moves = { [Field in "again" | "movesToCloud"]: ClosedWork[Field] };
