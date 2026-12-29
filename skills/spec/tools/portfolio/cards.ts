import { basename } from "node:path";
import type { BacklogItem } from "../backlog/items";
import { backlogIndex, backlogRef, remainingFiles } from "../cards/backlog-origin";
import { importHistory, type ImportEvidence } from "../record/import-history";
import type { Git } from "../core/git";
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
  evidence?: ReadonlyMap<string, ImportEvidence>;
}

export function fileEvidence(git: Git, view: RecordView | undefined, files: readonly BacklogItem[], projectDir: string) {
  if (!view || !files.length) return;
  const { origins } = backlogIndex(view);
  const ids = files.flatMap(item => origins.get(backlogRef(item, projectDir))?.card ?? []);
  return importHistory(git, view, ids);
}

export function selectCards({ projectDir, today, files, view, filter, expanded, evidence }: CardSelection) {
  const warnings: string[] = [];
  const unranked: string[] = [];
  const cards = view ? readCards(view) : [];
  const index = view && (files.length || filter) ? backlogIndex(view, cards) : undefined;
  const visible = index ? remainingFiles(files, index, projectDir, warnings, evidence) : files;
  const items = visible.filter(item => !filter || matchesItem(item, filter));
  const bySlug = new Set<string>();
  if (filter && index) {
    for (const [ref, source] of index.origins) {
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
