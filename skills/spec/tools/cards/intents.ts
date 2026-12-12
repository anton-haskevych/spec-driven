import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../core/commit";
import { isPlainObject } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { recordLayout, type RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { readActor, type SessionActor } from "../sessions/session-doc";
import { validateRecordDoc } from "../plan/kinds";
import { CARDS_FOLDER, cardDocPath, sourcesFolder } from "./paths";
import { closeCardPlan, type CloseCardIntent } from "./close";
import { coverPlan, type CoverIntent } from "./cover";
import { readSourceDoc, type SourceDoc } from "./source-doc";
import { setTagPlan, tagCardPlan, type SetTagIntent, type TagCardIntent, type TagFields } from "./tags";
import { cardSourcePlan, updateCardPlan, type CardFields, type See, type UpdateCardIntent } from "./plans";

export const CARD_COMMAND = "card";

export const MANAGED_SOURCE = "managed-card-source";
export interface ManagedSourceIntent {
  generation: string;
  cardVersion: string;
  expectedTip?: string;
  actor: SessionActor;
  source: SourceDoc;
}

export function readManagedSource(args: unknown): ManagedSourceIntent | undefined {
  if (!isPlainObject(args)) return;
  const { generation, cardVersion, expectedTip } = args;
  const actor = readActor(args.actor);
  const quote = readCardIntent({ action: "source", source: args.source });
  if (!actor || quote?.action !== "source" || typeof generation !== "string" || !generation
    || typeof cardVersion !== "string" || !/^[a-f0-9]{40}$/.test(cardVersion)) return;
  if (expectedTip !== undefined && (typeof expectedTip !== "string" || !fullCommit(expectedTip)
    || !isDeepStrictEqual(readSourceDoc(quote.source).doc, quote.source))) return;
  const intent = { generation, cardVersion, actor, source: quote.source, ...(expectedTip && { expectedTip }) };
  return isDeepStrictEqual(intent, args) ? intent : undefined;
}

function checkCard(view: RecordView, id: string, cardVersion: string, expectedTip?: string, proposed?: SourceDoc & { actor: SessionActor }) {
  const target = cardDocPath(id);
  if (expectedTip && (view.tip.kind !== "at" || view.tip.sha !== expectedTip || recordLayout(view) !== RECORD_LAYOUT)) {
    return { refused: "board changed, reread before continuing" };
  }
  if (view.version(target) !== cardVersion || validateRecordDoc(target, view.doc(target)).length) {
    return { refused: proposed ? "card changed, reread it before adding a source" : "card changed, reread it before editing" };
  }
  let matched = false;
  let origins = 0;
  const quotes = new Set<string>();
  const folder = sourcesFolder(id);
  for (const path of view.paths()) {
    if (expectedTip && path.startsWith(CARDS_FOLDER) && path.endsWith("/" + id + ".json") && path !== target) {
      return { refused: "ambiguous card identity" };
    }
    if (!path.startsWith(folder)) continue;
    const raw = view.doc(path);
    const source = readSourceDoc(raw).doc;
    if (!source || !isPlainObject(raw) || validateRecordDoc(path, raw).length) return { refused: "unreadable source at " + path };
    if (expectedTip) {
      const key = JSON.stringify([source.role, source.quote]);
      if (quotes.has(key) || ("actor" in raw && !isDeepStrictEqual(readActor(raw.actor), raw.actor))) {
        return { refused: "ambiguous source or attribution at " + path };
      }
      quotes.add(key);
    }
    if (source.role === "origin") origins++;
    if (source.role !== proposed?.role || source.quote !== proposed.quote.trim()) continue;
    if (matched || !isDeepStrictEqual(raw, proposed)) return { refused: "conflicting source or attribution at " + path };
    matched = true;
  }
  if (origins > 1 || (!origins && (expectedTip || proposed?.role !== "origin"))) return { refused: "missing or conflicting card origin" };
  return { matched };
}

export function pinnedCardProblem(view: RecordView, id: string, cardVersion: string, expectedTip: string): string | undefined {
  return checkCard(view, id, cardVersion, expectedTip).refused;
}

export function managedSourcePlan({ source, cardVersion, actor, expectedTip }: ManagedSourceIntent, see?: See): RecordPlan {
  const attributed = { ...source, actor };
  const plan = cardSourcePlan(attributed, see);
  return (view) => {
    const checked = checkCard(view, source.card, cardVersion, expectedTip, attributed);
    if (checked.refused) return { refused: checked.refused };
    return checked.matched ? { unchanged: true } : plan(view);
  };
}

// A card change that may wait in the outbox: everything but `card add`, which refuses offline because
// Claude quotes the new number at once.
export type CardIntent = ({ action: "update" } & UpdateCardIntent) | { action: "source"; source: SourceDoc } | ({ action: "cover" } & CoverIntent) | ({ action: "close" } & CloseCardIntent)
  | ({ action: "tag" } & TagCardIntent)
  | ({ action: "tag-set" } & SetTagIntent);

export function cardIntentPlan(intent: CardIntent, see?: See): RecordPlan {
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
  if (args.action !== "update" || typeof args.id !== "string" || !editableFields(args.fields, ["title", "commitment", "status", "priority", "due", "assignee", "note"])) return undefined;
  if (args.fields.status !== undefined && args.fields.status !== "open" && args.fields.status !== "doing") return undefined;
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
