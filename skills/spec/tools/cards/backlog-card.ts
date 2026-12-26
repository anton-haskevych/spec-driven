import { isAbsolute, relative } from "node:path";
import type { BacklogItem } from "../backlog/items";
import { withoutUndefined } from "../core/read-fields";
import type { RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { addCardEdit, cardPlan, type AddCardIntent, type See } from "./plans";
import type { SourceDoc } from "./source-doc";
import { readCards, readSources } from "./read";

export const BACKLOG_APP = "backlog";

// A backlog file becomes a card the next time it is touched: its body is the quote, the file is
// where it was said, and its tags, priority and due date carry over.
export function backlogCardIntent(item: BacklogItem, ref: string, at: string, coveredBy: readonly string[]): AddCardIntent {
  return withoutUndefined({
    title: item.title,
    commitment: "asked" as const,
    priority: item.priority,
    due: item.due,
    tags: item.tags,
    coveredBy: coveredBy.length > 0 ? [...coveredBy] : undefined,
    at,
    origin: { app: BACKLOG_APP, occurredAt: item.created ?? at, quote: item.body || item.title, ref },
  });
}

// Planned at the tip: of two sessions importing the same file, the second finds the first's card.
export function importCardPlan(intent: AddCardIntent, see?: See): RecordPlan {
  return cardPlan((view) => {
    const card = backlogOrigins(view).get(intent.origin.ref)?.card;
    return card ? { refused: `${intent.origin.ref} is already card ${card}` } : addCardEdit(view, intent);
  }, see);
}

export function cardItems(view: RecordView, includeLinked = false): BacklogItem[] {
  return readCards(view)
    .filter((card) => (card.status === "open" || card.status === "doing") && (includeLinked || !card.coveredBy.length))
    .map((card) => withoutUndefined({ file: "", card: card.id, slug: card.id, title: card.title, body: card.note ?? "", tags: card.tags, priority: card.priority, due: card.due }));
}

export function backlogOrigins(view: RecordView): Map<string, SourceDoc> {
  const origins = new Map<string, SourceDoc>();
  for (const card of readCards(view)) {
    const source = readSources(view, card.id).find(source => source.role === "origin" && source.app === BACKLOG_APP);
    if (source && !origins.has(source.ref)) origins.set(source.ref, source);
  }
  return origins;
}

export function remainingFiles(items: readonly BacklogItem[], origins: ReadonlyMap<string, SourceDoc>, projectDir: string, warnings: string[] = []): BacklogItem[] {
  return items.filter(item => {
    const ref = isAbsolute(item.file) ? relative(projectDir, item.file) : item.file;
    const origin = origins.get(ref);
    if (!origin) return true;
    if (origin.quote === (item.body || item.title)) return false;
    warnings.push(`${ref} differs from ${origin.card}. The file is still open.`);
    return true;
  });
}
