import type { ClosedWork } from "../../crew/closed-work";
import type { Pick } from "../../crew/pick";

// The phases a person moved to Claude's cloud, once their workers here have left. They need no slot.

// What the picker says about one phase that is named.
type Select = (work: Pick) => { picks: readonly Pick[]; reasons: readonly string[] };

export function movesNow({ again, movesToCloud }: Moves, isOurs: (work: Pick) => boolean, select: Select): { picks: Pick[]; waits: string[] } {
  const picks: Pick[] = [], waits: string[] = [];
  for (const work of again.filter(isOurs)) {
    const moving = movesToCloud(work);
    if (!moving) continue;
    if (moving.isHeld) waits.push(heldLine(work));
    else {
      const selected = select(work);
      picks.push(...selected.picks);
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
