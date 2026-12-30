import { isPlainObject } from "./document";

// Every kind of saved change this version can read, and what the sender, the news and the starts ask about it. A kind an
// older version could not send is tried again as soon as it has a row here.

interface ChangeKind {
  // What people call it. Changes with the same name are also taken for the same command: a corrected one replaces the
  // earlier one, and "tick" decides how evidence is handled.
  name: string;
  // What its arguments name: a spec, or a spec and those in `also`. Which specs a card is about, only the board knows.
  about: "spec" | "card";
  // Whether all of it stays on this computer when the board has no place for it. Otherwise its session only hears of it.
  keptWhenDropped: boolean;
  // How many documents it may change, when that is more than usual.
  mostOps?: number;
  // Versions before it can't send it, and they would send what was saved after it first. While it waits, every later change
  // of its specs is stored in a way they can't read either (`behind`).
  goesFirst?: true;
}

export const CHANGE_KINDS = {
  add: { name: "add", about: "spec", keptWhenDropped: false },
  addWork: { name: "add", about: "spec", keptWhenDropped: false },
  split: { name: "split", about: "spec", keptWhenDropped: false },
  addPlaced: { name: "add", about: "spec", keptWhenDropped: true, goesFirst: true },
  splitPlaced: { name: "split", about: "spec", keptWhenDropped: true, goesFirst: true },
  revise: { name: "revise", about: "spec", keptWhenDropped: true, mostOps: 500, goesFirst: true },
  splitWork: { name: "split", about: "spec", keptWhenDropped: false },
  move: { name: "move", about: "spec", keptWhenDropped: false },
  moveWork: { name: "move", about: "spec", keptWhenDropped: false },
  set: { name: "set", about: "spec", keptWhenDropped: false },
  setWork: { name: "set", about: "spec", keptWhenDropped: false },
  task: { name: "task", about: "spec", keptWhenDropped: false },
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

// The specs a change names itself, the main one first. A card change names none.
export function namedSpecs(args: unknown): string[] {
  if (!isPlainObject(args) || typeof args.spec !== "string") return [];
  return [args.spec, ...Array.isArray(args.also) ? args.also.filter((each) => typeof each === "string") : []];
}

export const namesSpec = (args: unknown, spec: string): boolean => namedSpecs(args).includes(spec);

interface Change { command: string; args: unknown }

const BEHIND = "behindPlanChange";

// How a change is stored while `waiting` ones are there.
export function asStored(change: Change, waiting: readonly Change[]): Change {
  const specs = namedSpecs(change.args), [spec] = specs;
  if (spec === undefined || kindOf(change.command)?.goesFirst || !waiting.some(({ command, args }) => kindOf(command)?.goesFirst && specs.some((each) => namesSpec(args, each)))) return change;
  return { command: BEHIND, args: { spec, ...change } };
}

// Everybody else sees the change itself.
export function fromStored(stored: Change): Change {
  const { command, args } = stored;
  return command === BEHIND && isPlainObject(args) && typeof args.command === "string" ? { command: args.command, args: args.args } : stored;
}
