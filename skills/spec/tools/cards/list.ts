import type { WorkKind } from "../core/work-kind";
import { reserved, workOf } from "./work-tag";
import { compareCards } from "./ranking";
import { priorityRank } from "../core/schedule";
import { readTags, tagLabel } from "./tags";
import type { RecordView } from "../record/view";
import { commitmentLabel, type CardDoc } from "./card-doc";
import { cardNumber } from "./paths";
import { originOf, readCards } from "./read";
import type { SourceDoc } from "./source-doc";

export interface CardRow {
  work?: WorkKind[];
  workProblem?: string;
  card: CardDoc;
  origin?: SourceDoc;
}

// Open cards (all with `all`), most urgent first; `tag` keeps one tag's cards, matched without case.
export function cardRows(view: RecordView, today: string, options: { inherit?: (refs: readonly string[]) => WorkKind[]; all?: boolean; tag?: string } = {}): CardRow[] {
  const tag = options.tag?.toLowerCase();
  return readCards(view)
    .filter((card) => options.all || card.status === "open" || card.status === "doing")
    .filter((card) => tag === undefined || card.tags.some((each) => each.toLowerCase() === tag))
    .toSorted((a, b) => compareCards(a, b, today) || (cardNumber(a.id) ?? 0) - (cardNumber(b.id) ?? 0))
    .map((card) => {
      const origin = originOf(view, card.id);
      const row = origin ? { card, origin } : { card };
      const { work, problem } = workOf(card.tags);
      if (problem) return { ...row, workProblem: problem };
      const kinds = work ? [work] : options.inherit?.(card.coveredBy);
      return kinds?.length ? { ...row, work: kinds } : row;
    });
}

export interface TagGroup {
  heading: string;
  rows: CardRow[];
}

const NO_TAG = "No tag";
const ordinaryTags = (card: CardDoc) => card.tags.filter(tag => !reserved(tag));

// The list by tag: a card sits under each of its tags; tags by their priority, then name; untagged last.
export function groupByTag(rows: readonly CardRow[], view: RecordView): TagGroup[] {
  const details = new Map(readTags(view).map((tag) => [tag.name.toLowerCase(), tag]));
  const names = [...new Set(rows.flatMap((row) => ordinaryTags(row.card)))];
  const ranked = names.toSorted((a, b) => priorityRank(details.get(a.toLowerCase())?.priority) - priorityRank(details.get(b.toLowerCase())?.priority) || a.localeCompare(b));
  const groups = ranked.map((name) => {
    const tag = details.get(name.toLowerCase());
    return { heading: tag ? tagLabel(tag) : name, rows: rows.filter((row) => row.card.tags.includes(name)) };
  });
  const untagged = rows.filter((row) => ordinaryTags(row.card).length === 0);
  return untagged.length > 0 ? [...groups, { heading: NO_TAG, rows: untagged }] : groups;
}

export function cardLine({ card, origin, work, workProblem }: CardRow): string {
  const facts = [
    workProblem ?? (work ? `work: ${work.join(", ")}` : undefined),
    ordinaryTags(card).join(", "),
    card.assignee,
    card.due ? `due ${card.due}` : undefined,
    card.coveredBy.length > 0 ? `covered by ${card.coveredBy.join(", ")}` : "nothing covers it",
  ].filter(Boolean);
  const head = [card.id, card.priority, commitmentLabel(card.commitment), card.status].filter(Boolean).join(" · ");
  return [`${head} — ${card.title} · ${facts.join(" · ")}`, ...(origin ? [`  ${quoteLine(origin)}`] : [])].join("\n");
}

export function quoteLine(source: SourceDoc): string {
  const who = [source.person, source.app, source.occurredAt.slice(0, 10)].filter(Boolean).join(", ");
  return `“${source.quote}” — ${who}`;
}

export function cardsSummary(rows: readonly CardRow[], all: boolean): string {
  if (rows.length === 0) return all ? "card: none on the board" : "card: none open on the board";
  return `card: ${rows.length} ${all ? "" : "open "}${rows.length === 1 ? "card" : "cards"}`;
}
