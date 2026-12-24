// Every `crew` command, as data. Whoever has to know something about one of them asks here.

interface ActionFacts {
  // Whether it changes something. Only the active session in the main checkout may, and a newer plugin stops it.
  changes: boolean;
  // It may start somebody. The six slots belong to the whole computer, so every clone has to be in the hub first.
  startsWork?: true;
  // It works while this clone's crews are still in the files of an older version.
  worksBeforeTheMove?: true;
  // It shows nothing of the board and decides nothing by it, or reads the remote by itself.
  needsNoBoard?: true;
}

export const CREW_ACTIONS = {
  board: { changes: false, worksBeforeTheMove: true },
  overseer: { changes: false },
  // A worker that asks about its own work is noted as having heard it. That needs no overseer.
  instructions: { changes: false, needsNoBoard: true },
  check: { changes: false },
  wait: { changes: false, worksBeforeTheMove: true, needsNoBoard: true },
  note: { changes: true, needsNoBoard: true },
  rotate: { changes: true, needsNoBoard: true },
  start: { changes: true, startsWork: true },
  resume: { changes: true, startsWork: true },
  tick: { changes: true, startsWork: true },
  launch: { changes: true, startsWork: true },
  continue: { changes: true },
  release: { changes: true },
  message: { changes: true },
  direct: { changes: true },
  pause: { changes: true },
  handoff: { changes: true },
  ask: { changes: true },
  answer: { changes: true },
  "give-up": { changes: true },
} as const satisfies Record<string, ActionFacts>;

export type CrewAction = keyof typeof CREW_ACTIONS;

const isAction = (name: string): name is CrewAction => Object.hasOwn(CREW_ACTIONS, name);

export function crewAction(name: string | undefined): { name: CrewAction; facts: ActionFacts } | undefined {
  return name !== undefined && isAction(name) ? { name, facts: CREW_ACTIONS[name] } : undefined;
}
