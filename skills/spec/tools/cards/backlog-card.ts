import type { BacklogItem } from "../backlog/items";
import { withoutUndefined } from "../core/read-fields";
import { IMPORT_TRAILER } from "../record/event-rules";
import type { RecordPlan } from "../record/write";
import { addCardEdit, cardPlan, type AddCardIntent, type See } from "./plans";
import { BACKLOG_APP, backlogIndex, cardText } from "./backlog-origin";

export function backlogCardIntent(item: BacklogItem, ref: string, at: string, coveredBy: readonly string[]): AddCardIntent {
  return withoutUndefined({
    title: cardText(item.title),
    commitment: "asked" as const,
    priority: item.priority,
    due: item.due,
    tags: item.tags,
    coveredBy: coveredBy.length > 0 ? [...coveredBy] : undefined,
    at,
    origin: { app: BACKLOG_APP, occurredAt: item.created ?? at, quote: cardText(item.body || item.title), ref },
  });
}

// Planned at the tip: of two sessions importing the same file, the second finds the first's card.
export function importCardPlan(intent: AddCardIntent, see?: See, version?: string): RecordPlan {
  return cardPlan((view) => {
    const { origins, uncertain } = backlogIndex(view);
    const ref = intent.origin.ref;
    if (uncertain.has(ref)) return { refused: ref + " has an uncertain backlog origin" };
    const card = origins.get(ref)?.card;
    if (card) return { refused: ref + " is already card " + card };
    const edit = addCardEdit(view, intent);
    if (!edit.id || !version) return edit;
    return { ...edit, message: withImportEvidence(edit.message, [{ id: edit.id, version }]) };
  }, see);
}

export function withImportEvidence(subject: string, imports: readonly { id: string; version: string }[]) {
  const lines = imports.map(({ id, version }) => IMPORT_TRAILER + ": " + id + " " + version);
  return lines.length ? subject + "\n\n" + lines.join("\n") : subject;
}
