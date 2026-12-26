import { isCardWork, reserved, type CardWork } from "./work-tag";
import type { SavedChange } from "../record/unsent";
import { isPlainObject } from "../record/document";
import type { RecordPlan } from "../record/write";
import { closeCardPlan, type CloseCardIntent } from "./close";
import { coverPlan, type CoverIntent } from "./cover";
import { readSourceDoc, type SourceDoc } from "./source-doc";
import { setTagPlan, tagCardPlan, type SetTagIntent, type TagCardIntent, type TagFields } from "./tags";
import { cardSourcePlan, updateCardPlan, type CardFields, type See, type UpdateCardIntent } from "./plans";

export const CARD_COMMAND = "card";
export const CARD_WORK_COMMAND = "cardWork";

export function isCardCommand(command: string): boolean {
  return command === CARD_COMMAND || command === CARD_WORK_COMMAND;
}

export function commandForCard(intent: CardIntent, pending: readonly SavedChange[] = []): string {
  if (intent.action === "work" || (intent.action === "tag" && [...intent.add, ...intent.remove].some(reserved))) return CARD_WORK_COMMAND;
  // An older sender cannot see which path an unknown command holds. Keep later edits behind it.
  if ("id" in intent && pending.some(({ command, args }) => command === CARD_WORK_COMMAND && isPlainObject(args) && args.id === intent.id)) return CARD_WORK_COMMAND;
  return CARD_COMMAND;
}

// A card change that is saved first and sent later: everything but `card add`, which refuses offline because Claude
// quotes the new number at once.
export type CardIntent = ({ action: "update" } & UpdateCardIntent) | { action: "source"; source: SourceDoc } | ({ action: "cover" } & CoverIntent) | ({ action: "close" } & CloseCardIntent)
  | ({ action: "work"; work: CardWork } & UpdateCardIntent)
  | ({ action: "tag" } & TagCardIntent)
  | ({ action: "tag-set" } & SetTagIntent);

export function canRemoveCoverage(intent: CardIntent): intent is Extract<CardIntent, { action: "close" | "cover" }> {
  return intent.action === "close" || (intent.action === "cover" && intent.remove.length > 0);
}

export function cardIntentPlan(intent: CardIntent, see?: See): RecordPlan {
  if (intent.action === "work") return intent.ifVersion ? updateCardPlan(intent, see) : tagCardPlan(intent, see);
  if (intent.action === "update") return updateCardPlan(intent, see);
  if (intent.action === "cover") return coverPlan(intent, see);
  if (intent.action === "close") return closeCardPlan(intent, see);
  if (intent.action === "tag") return tagCardPlan(intent, see);
  if (intent.action === "tag-set") return setTagPlan(intent, see);
  return cardSourcePlan(intent.source, see);
}

export function readCardIntent(args: unknown): CardIntent | undefined {
  if (!isPlainObject(args)) return undefined;
  if (args.ifVersion !== undefined && (typeof args.ifVersion !== "string" || !args.ifVersion.trim())) return undefined;
  if (args.action === "source") {
    const source = readSourceDoc(args.source).doc;
    if (!source || !isPlainObject(args.source) || Object.keys(args.source).some((key) => !Object.hasOwn(source, key))) return undefined;
    return { action: "source", source: { ...source, ...args.source } };
  }
  if (args.action === "cover" || args.action === "tag") return refListIntentOf(args, args.action);
  if (args.action === "tag-set") return typeof args.name === "string" && editableFields(args.fields, ["kind", "priority", "summary"]) ? { action: "tag-set", name: args.name, fields: args.fields as TagFields, ...versionOf(args) } : undefined;
  if (args.action === "close") return closeIntentOf(args);
  if ((args.action !== "update" && args.action !== "work") || typeof args.id !== "string" || !editableFields(args.fields, ["title", "commitment", "status", "priority", "due", "assignee", "note"])) return undefined;
  if (args.fields.status !== undefined && args.fields.status !== "open" && args.fields.status !== "doing") return undefined;
  if (args.action === "work") {
    if (!isCardWork(args.work) || (!args.ifVersion && Object.keys(args.fields).length)) return undefined;
    return { action: "work", id: args.id, fields: args.fields as CardFields, work: args.work, ...versionOf(args) };
  }
  return { action: "update", id: args.id, fields: args.fields as CardFields, ...versionOf(args) };
}

function editableFields(value: unknown, keys: readonly string[]): value is Record<string, string | null> {
  return isPlainObject(value) && Object.entries(value).every(([key, field]) => keys.includes(key) && (field === null || typeof field === "string"));
}

function refListIntentOf(args: Record<string, unknown>, action: "cover" | "tag"): CardIntent | undefined {
  const texts = (value: unknown) => (Array.isArray(value) && value.every((item) => typeof item === "string") ? value : undefined);
  const [add, remove] = [texts(args.add), texts(args.remove)];
  return typeof args.id === "string" && add && remove ? { action, id: args.id, add, remove } : undefined;
}

function versionOf(args: Record<string, unknown>): { ifVersion?: string } {
  return typeof args.ifVersion === "string" ? { ifVersion: args.ifVersion } : {};
}

function closeIntentOf(args: Record<string, unknown>): CardIntent | undefined {
  const { id, status, at, by, why } = args;
  if (status !== "done" && status !== "dropped") return undefined;
  return [id, at, by, why].every((value) => typeof value === "string") ? { action: "close", id: String(id), status, at: String(at), by: String(by), why: String(why) } : undefined;
}
