import { inScope } from "../../crew/scope";
import { placing } from "../../crew/rules/cloud-places";
import { ofCrewInCloud, type CrewRun, type Worker } from "../../crew/rules/crews";
import { roomInCloud, whyHere } from "./cloud-filling";
import { selectWork } from "./tick-selection";
import type { ClosedWork, Moving } from "../../crew/closed-work";
import type { Pick } from "../../crew/pick";

export type MovePick = Pick & { move: Moving };

export async function initialPicks(asked: Parameters<typeof selectWork>[0], run: CrewRun, workers: readonly Worker[], refresh?: () => Promise<void>) {
  const { closed, scope, world, deps, slots } = asked;
  const moves = asked.paused ? { picks: [], waits: [] } : movesNow(closed, ({ spec }) => inScope(spec, scope),
    target => selectWork({ ...asked, target, exceptional: true, slots: 1 }));
  const openings = (run.cloudWorkers ?? 0) - ofCrewInCloud({ workers }, run) - moves.picks.length;
  const stays = whyHere(world, closed, workers);
  if (refresh && !asked.paused && openings > 0) {
    const demand = placing({ here: 0, cloud: 1 }, stays);
    if (selectWork({ ...asked, places: demand }).picks.length) await refresh();
  }
  const cloud = roomInCloud(workers, run, deps);
  const places = run.cloudWorkers ? placing({ here: slots, cloud: Math.max(0, cloud.free - moves.picks.length) }, stays) : undefined;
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
