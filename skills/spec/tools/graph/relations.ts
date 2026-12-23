import { isRecord, stringField, type FrontmatterData } from "../core/frontmatter";
import { parseRef } from "../core/phase-ref";

export type RelationType = "part-of" | "needs" | "supersedes" | "related";

export interface Relation {
  type: RelationType;
  target: string;
  phases?: string;
  note?: string;
}

const LIST_TYPES: RelationType[] = ["needs", "supersedes", "related"];

export function parseRelations(data: FrontmatterData): Relation[] {
  const parent = stringField(data, "part-of");
  const relations: Relation[] = parent ? [{ type: "part-of", ...parseRef(parent) }] : [];
  for (const type of LIST_TYPES) {
    for (const item of asList(data[type])) relations.push({ type, ...item });
  }
  return relations;
}

function asList(value: unknown): Array<Omit<Relation, "type">> {
  const items = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return items.flatMap((item) => {
    if (typeof item === "string" && item.trim()) return [parseRef(item.trim())];
    if (!isRecord(item)) return [];
    return Object.entries(item).map(([ref, note]) => ({ ...parseRef(ref), note: typeof note === "string" ? note : undefined }));
  });
}
