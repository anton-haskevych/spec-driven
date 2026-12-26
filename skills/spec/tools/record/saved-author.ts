import { isDeepStrictEqual } from "node:util";
import { isPlainObject } from "./document";
import { readActor, sameActor, type SessionActor } from "../sessions/session-doc";
import type { SessionFacts } from "../sessions/stamp";

export interface SavedAuthor {
  actor?: SessionActor;
  facts?: SessionFacts;
  authorProblem?: string;
}

const INVALID = "the saved writer details are unreadable";
const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const count = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

function readFacts(value: unknown): SessionFacts | undefined {
  const actor = readActor(value);
  if (!actor || !isPlainObject(value)) return undefined;
  const { who, tree, branch, work } = value;
  if (!text(who) || !text(tree) || (branch !== undefined && !text(branch))) return undefined;
  const facts: SessionFacts = { ...actor, who, tree, ...(branch !== undefined && { branch }) };
  if (work !== undefined) {
    if (!isPlainObject(work) || !count(work.edited) || (work.ahead !== undefined && !count(work.ahead))) return undefined;
    facts.work = { edited: work.edited, ...(work.ahead !== undefined && { ahead: work.ahead }) };
  }
  return isDeepStrictEqual(facts, value) ? facts : undefined;
}

export function readAuthor(value: unknown): SavedAuthor {
  if (!isPlainObject(value)) return { authorProblem: INVALID };
  const actor = readActor(value.actor), facts = readFacts(value.facts);
  const author = { ...(actor && { actor }), ...(facts && { facts }) };
  if (!isDeepStrictEqual(value, author)) return { ...author, authorProblem: INVALID };
  if (facts && (!actor || !sameActor(actor, facts))) return { ...author, authorProblem: "the session stamp and saved writer disagree" };
  return author;
}
