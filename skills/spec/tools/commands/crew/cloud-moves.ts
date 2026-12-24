import type { ClosedWork } from "../../crew/closed-work";
import type { Pick } from "../../crew/pick";

// The phases a person moved to Claude's cloud, once their workers here have left. They need no slot.

// What the picker says about one phase that is named.
type Select = (work: Pick) => { picks: readonly Pick[]; reasons: readonly string[] };

export function movesNow({ again, movesToCloud }: Moves, isOurs: (work: Pick) => boolean, select: Select): { picks: Pick[]; waits: string[] } {
  const picks: Pick[] = [], waits: string[] = [];
  for (const work of again.filter(isOurs)) {
    const moving = movesToCloud(work), command = `crew launch execute ${work.spec} ${work.phase}`;
    if (!moving) continue;
    if (moving.isHeld) waits.push(`Needs you: ${work.spec} ${work.phase} runs nowhere. It was moved to the cloud, and its start there came to nothing. There again: ${command} --cloud · here: ${command}`);
    else {
      const selected = select(work);
      picks.push(...selected.picks);
      waits.push(...selected.reasons);
    }
  }
  return { picks, waits };
}

type Moves = { [Field in "again" | "movesToCloud"]: ClosedWork[Field] };
