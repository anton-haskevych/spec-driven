import { basename } from "node:path";
import type { BacklogItem } from "../backlog/items";
import { backlogOrigins, remainingFiles } from "../cards/backlog-card";
import type { SourceDoc } from "../cards/source-doc";
import { isUnranked } from "../cards/ranking";
import { readCards } from "../cards/read";
import { withoutUndefined } from "../core/read-fields";
import type { RecordView } from "../record/view";
import { matchesItem, orderBacklog } from "./order";

interface CardSelection {
  projectDir: string;
  today: string;
  files: readonly BacklogItem[];
  view?: RecordView;
  filter?: string;
  expanded?: boolean;
}

export function selectCards({ projectDir, today, files, view, filter, expanded }: CardSelection) {
  const warnings: string[] = [];
  const unranked: string[] = [];
  const cards = view ? readCards(view) : [];
  const origins = view && (files.length || filter) ? backlogOrigins(view, cards) : new Map<string, SourceDoc>();
  const items = remainingFiles(files, origins, projectDir, warnings).filter(item => !filter || matchesItem(item, filter));
  const bySlug = new Set<string>();
  if (filter) {
    for (const [ref, source] of origins) {
      if (basename(ref, ".md").toLowerCase().includes(filter.toLowerCase())) bySlug.add(source.card);
    }
  }
  for (const card of cards) {
    if (card.status !== "open" && card.status !== "doing") continue;
    if (!expanded && !filter && isUnranked(card)) {
      unranked.push(card.id);
      continue;
    }
    const item = withoutUndefined({ file: "", card: card.id, slug: card.id, title: card.title, body: card.note ?? "", tags: card.tags, priority: card.priority, due: card.due });
    if (!filter || bySlug.has(card.id) || matchesItem(item, filter)) items.push(item);
  }
  return { backlog: orderBacklog(items, today), unranked, warnings };
}
