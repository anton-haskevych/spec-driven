import type { FrontmatterData } from "../core/frontmatter";
import { oneOf, optionalText, requiredText, stringArray, withoutUndefined } from "../core/read-fields";
import { readSchedule, type Priority } from "../core/schedule";
import { readObject, type DocRead } from "../plan/docs/read";
import { contactProblems } from "./contact";
import { isCardId } from "./paths";

export const CARD_STATUSES = ["open", "doing", "done", "dropped"] as const;
export type CardStatus = (typeof CARD_STATUSES)[number];
export const CAPTURE_COMMITMENTS = ["promised", "asked"] as const;
export const COMMITMENTS = [...CAPTURE_COMMITMENTS, "idea"] as const;
export type Commitment = (typeof COMMITMENTS)[number];

export function commitmentLabel(value: Commitment) {
  return value === "idea" ? undefined : value;
}

export function captureCommitment(value: string | undefined) {
  return value === "idea" ? "asked" : value;
}

// How a card ended: done with evidence (a merged commit, a data check, the assignee's word) or dropped
// with a reason, by whom and when.
export interface CardEnd {
  at: string;
  by: string;
  why: string;
}

// What someone wants, in one line, with what covers it. Never deleted: closed (done) or dropped.
// `coveredBy` holds `<spec>` or `<spec>#<phase|N-M>`; the spec side is computed from it.
export interface CardDoc {
  id: string;
  title: string;
  status: CardStatus;
  commitment: Commitment;
  priority?: Priority;
  due?: string;
  assignee?: string;
  tags: string[];
  coveredBy: string[];
  note?: string;
  createdAt: string;
  closed?: CardEnd;
}

const FIELDS = new Set(["id", "title", "status", "commitment", "priority", "due", "assignee", "tags", "coveredBy", "note", "createdAt", "closed"]);
const COVER_REF = /^[^#\s]+(#\S+)?$/;

export function readCardDoc(value: unknown): DocRead<CardDoc> {
  return readObject(value, "card", readCardFields);
}

function readCardFields(fields: FrontmatterData, problems: string[]): CardDoc {
  const schedule = readSchedule(fields);
  const doc = withoutUndefined({
    id: cardId(fields.id, "id", problems),
    title: requiredText(fields.title, "title", problems) ?? "",
    status: required(oneOf(fields.status, CARD_STATUSES, "status", problems), "status", CARD_STATUSES, fields.status, problems),
    commitment: fields.commitment === "idea" ? "idea" as const : required(oneOf(fields.commitment, CAPTURE_COMMITMENTS, "commitment", problems), "commitment", CAPTURE_COMMITMENTS, fields.commitment, problems),
    priority: schedule.priority,
    due: schedule.due,
    assignee: optionalText(fields.assignee, "assignee", problems),
    tags: stringArray(fields.tags, "tags", problems),
    coveredBy: coverRefs(fields.coveredBy, problems),
    note: optionalText(fields.note, "note", problems),
    createdAt: requiredText(fields.createdAt, "createdAt", problems) ?? "",
    closed: readEnd(fields.closed, problems),
  });
  const ended = doc.status === "done" || doc.status === "dropped";
  if (ended !== (doc.closed !== undefined)) problems.push(ended ? `a ${doc.status} card says why in closed: { at, by, why }` : `an ${doc.status} card has no closed`);
  problems.push(...schedule.problems);
  problems.push(...Object.keys(fields).filter((key) => !FIELDS.has(key)).map((key) => `unknown field: ${key}`));
  problems.push(...contactProblems("title", doc.title), ...contactProblems("note", doc.note));
  return doc;
}

export function cardId(value: unknown, key: string, problems: string[]): string {
  if (isCardId(value)) return value;
  problems.push(`${key} must look like c<n>, not "${String(value)}"`);
  return "";
}

function required<T extends string>(read: T | undefined, key: string, allowed: readonly T[], raw: unknown, problems: string[]): T {
  if (raw === undefined) problems.push(`${key} must be ${allowed.join(", ")}`);
  return read ?? allowed[0]!;
}

function coverRefs(value: unknown, problems: string[]): string[] {
  const refs = stringArray(value, "coveredBy", problems);
  problems.push(...refs.filter((ref) => !COVER_REF.test(ref)).map((ref) => `coveredBy: "${ref}" is not <spec> or <spec>#<phases>`));
  return refs;
}

function readEnd(value: unknown, problems: string[]): CardEnd | undefined {
  if (value === undefined) return undefined;
  const fields = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as FrontmatterData) : {};
  const own: string[] = [];
  const end = { at: requiredText(fields.at, "at", own) ?? "", by: requiredText(fields.by, "by", own) ?? "", why: requiredText(fields.why, "why", own) ?? "" };
  problems.push(...own.map((problem) => `closed: ${problem}`), ...contactProblems("closed.why", end.why));
  return own.length === 0 ? end : undefined;
}
