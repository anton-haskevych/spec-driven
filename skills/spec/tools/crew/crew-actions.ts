import type { BoardNeed } from "../core/board-need";

// Every `crew` command, as data. Whoever has to know something about one of them asks here.

interface ActionFacts {
  // Whether it changes something. Only the active session in the main checkout may, and a newer plugin stops it.
  changes: boolean;
  // It may start somebody. The six slots belong to the whole computer, so every clone has to be in the hub first.
  startsWork?: true;
  // It works while this clone's crews are still in the files of an older version.
  worksBeforeTheMove?: true;
  needs: BoardNeed;
}

export const CREW_ACTIONS = {
  board: { changes: false, needs: "hub", worksBeforeTheMove: true },
  overseer: { changes: false, needs: "hub" },
  // A worker that asks about its own work is noted as having heard it. That needs no overseer.
  instructions: { changes: false, needs: "none" },
  check: { changes: false, needs: "hub" },
  // It looks by itself for as long as it waits.
  wait: { changes: false, needs: "none", worksBeforeTheMove: true },
  note: { changes: true, needs: "none" },
  rotate: { changes: true, needs: "none" },
  start: { changes: true, needs: "fresh", startsWork: true },
  resume: { changes: true, needs: "fresh", startsWork: true },
  tick: { changes: true, needs: "fresh", startsWork: true },
  launch: { changes: true, needs: "fresh", startsWork: true },
  continue: { changes: true, needs: "fresh" },
  release: { changes: true, needs: "fresh" },
  message: { changes: true, needs: "hub" },
  // The command it passes on says what that one needs.
  direct: { changes: true, needs: "none" },
  pause: { changes: true, needs: "none" },
  handoff: { changes: true, needs: "none" },
  ask: { changes: true, needs: "hub" },
  answer: { changes: true, needs: "hub" },
  "give-up": { changes: true, needs: "hub" },
} as const satisfies Record<string, ActionFacts>;

export type CrewAction = keyof typeof CREW_ACTIONS;

const isAction = (name: string): name is CrewAction => Object.hasOwn(CREW_ACTIONS, name);

export function crewAction(name: string | undefined): { name: CrewAction; facts: ActionFacts } | undefined {
  return name !== undefined && isAction(name) ? { name, facts: CREW_ACTIONS[name] } : undefined;
}
