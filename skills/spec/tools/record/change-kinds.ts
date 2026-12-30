import { isPlainObject } from "./document";

// Every kind of saved change this version can read, and what the sender, the news and the starts ask about it. A kind an
// older version could not send is tried again as soon as it has a row here.

interface ChangeKind {
  // What people call it. Changes with the same name are also taken for the same command: a corrected one replaces the
  // earlier one, and "tick" decides how evidence is handled.
  name: string;
  // What its arguments name: a spec, or a spec and those in `also`. Which specs a card is about, only the board knows. What a
  // session says about itself changes no spec, though it names one.
  about: "spec" | "card" | "session";
  // Whether all of it stays on this computer when the board has no place for it. Otherwise its session only hears of it.
  keptWhenDropped: boolean;
  // How many documents it may change, when that is more than usual.
  mostOps?: number;
  // Versions before it can't send it, and they would send what was saved after it first. While it waits, every later change
  // of its specs is stored in a way they can't read either (`behind`).
  goesFirst?: true;
  // It brings the plan of its spec. When that finds no place, what was saved for the plan later finds none either.
  bringsPlan?: true;
}

export const CHANGE_KINDS = {
  add: { name: "add", about: "spec", keptWhenDropped: false },
  addWork: { name: "add", about: "spec", keptWhenDropped: false },
  split: { name: "split", about: "spec", keptWhenDropped: false },
  addPlaced: { name: "add", about: "spec", keptWhenDropped: true, goesFirst: true },
  splitPlaced: { name: "split", about: "spec", keptWhenDropped: true, goesFirst: true },
  newPlan: { name: "new plan", about: "spec", keptWhenDropped: true, mostOps: 500, goesFirst: true, bringsPlan: true },
  session: { name: "session", about: "session", keptWhenDropped: false },
  revise: { name: "revise", about: "spec", keptWhenDropped: true, mostOps: 500, goesFirst: true },
  // The same with the results that the user asked for.
  reviseCovered: { name: "revise", about: "spec", keptWhenDropped: true, mostOps: 500, goesFirst: true },
  splitWork: { name: "split", about: "spec", keptWhenDropped: false },
  move: { name: "move", about: "spec", keptWhenDropped: false },
  moveWork: { name: "move", about: "spec", keptWhenDropped: false },
  set: { name: "set", about: "spec", keptWhenDropped: false },
  setWork: { name: "set", about: "spec", keptWhenDropped: false },
  task: { name: "task", about: "spec", keptWhenDropped: false },
  // With the results that the user asked for, so that it never takes away the last task for one.
  taskCovered: { name: "task", about: "spec", keptWhenDropped: true, goesFirst: true },
  tick: { name: "tick", about: "spec", keptWhenDropped: true },
  tickWork: { name: "tick", about: "spec", keptWhenDropped: true },
  deployed: { name: "deployed", about: "spec", keptWhenDropped: true },
  "confirm-release": { name: "deployed", about: "spec", keptWhenDropped: true },
  field: { name: "field", about: "spec", keptWhenDropped: true },
  "explicit-status": { name: "explicit-status", about: "spec", keptWhenDropped: true },
  note: { name: "note", about: "spec", keptWhenDropped: true },
  park: { name: "park", about: "spec", keptWhenDropped: false },
  unpark: { name: "unpark", about: "spec", keptWhenDropped: false },
  ask: { name: "ask", about: "spec", keptWhenDropped: false },
  answer: { name: "answer", about: "spec", keptWhenDropped: false },
  pushed: { name: "pushed", about: "spec", keptWhenDropped: false },
  card: { name: "card", about: "card", keptWhenDropped: false },
  cardWork: { name: "cardWork", about: "card", keptWhenDropped: false },
} satisfies Record<string, ChangeKind>;

export type ChangeKindName = keyof typeof CHANGE_KINDS;

// Undefined: a newer version saved it.
export function kindOf(command: string): ChangeKind | undefined {
  const kinds: Record<string, ChangeKind> = CHANGE_KINDS;
  return Object.hasOwn(kinds, command) ? kinds[command] : undefined;
}

interface Change { command: string; args: unknown }

// The specs a change is about, the main one first. A card change names none. A kind of a newer version is taken for one about
// its spec.
export function namedSpecs({ command, args }: Change): string[] {
  if (kindOf(command)?.about === "session" || !isPlainObject(args) || typeof args.spec !== "string") return [];
  return [args.spec, ...Array.isArray(args.also) ? args.also.filter((each) => typeof each === "string") : []];
}

export const namesSpec = (change: Change, spec: string): boolean => namedSpecs(change).includes(spec);

const BEHIND = "behindPlanChange";

// How a change is stored while `waiting` ones are there.
export function asStored(change: Change, waiting: readonly Change[]): Change {
  const specs = namedSpecs(change), [spec] = specs;
  if (spec === undefined || kindOf(change.command)?.goesFirst || !waiting.some((earlier) => kindOf(earlier.command)?.goesFirst && specs.some((each) => namesSpec(earlier, each)))) return change;
  return { command: BEHIND, args: { spec, ...change } };
}

// Everybody else sees the change itself.
export function fromStored(stored: Change): Change {
  const { command, args } = stored;
  return command === BEHIND && isPlainObject(args) && typeof args.command === "string" ? { command: args.command, args: args.args } : stored;
}
