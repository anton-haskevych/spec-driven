import { isPlainObject } from "./document";

// Every kind of saved change this version can read, and what the sender, the news and the starts ask about it. A kind an
// older version could not send is tried again as soon as it has a row here.

interface ChangeKind {
  // What people call it. Changes with the same name are also taken for the same command: a corrected one replaces the
  // earlier one, and "tick" decides how evidence is handled.
  name: string;
  // What its arguments name. Which specs a card is about, only the board knows.
  about: "spec" | "card";
  // Whether all of it stays on this computer when the board has no place for it. Otherwise its session only hears of it.
  keptWhenDropped: boolean;
  // How many documents it may change, when that is more than usual.
  mostOps?: number;
}

export const CHANGE_KINDS = {
  add: { name: "add", about: "spec", keptWhenDropped: false },
  addWork: { name: "add", about: "spec", keptWhenDropped: false },
  split: { name: "split", about: "spec", keptWhenDropped: false },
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

// The spec a change names itself. A card change names none.
export function namedSpec(args: unknown): string | undefined {
  return isPlainObject(args) && typeof args.spec === "string" ? args.spec : undefined;
}
