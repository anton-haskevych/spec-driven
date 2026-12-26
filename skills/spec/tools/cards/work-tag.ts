import { isWorkKind, type WorkKind } from "../core/work-kind";

export type CardWork = Exclude<WorkKind, "check" | "ask">;

export function isCardWork(value: unknown): value is CardWork {
  return isWorkKind(value) && value !== "check" && value !== "ask";
}

export function workRefusal(value: string): string {
  return `"${value}" cannot be a card kind. Choose design, code or setup. Run checks now and ask or send messages directly. See idea.md, What is a card.`;
}

export function workTag(work: CardWork): string {
  return `Work: ${work}`;
}

export const reserved = (tag: string) => /^work:/i.test(tag.trim());

export function workOf(tags: readonly string[]): { work?: CardWork; problem?: string } {
  const names = tags.filter(reserved);
  const [first] = names;
  if (!first) return {};
  if (names.length > 1) return { problem: `Choose only one work kind. Found ${names.join(", ")}.` };
  const kind = first.trim().slice("Work:".length).trim().toLowerCase();
  return isCardWork(kind) ? { work: kind } : { problem: workRefusal(first) };
}
