import { isWorkKind, type WorkKind } from "../core/work-kind";

export interface WorkInfo {
  work?: WorkKind[];
  workProblem?: string;
}

export function cardWork(tags: readonly string[], inherit: () => WorkKind[] | undefined): WorkInfo {
  const { work, problem } = workOf(tags);
  if (problem) return { workProblem: problem };
  const kinds = work ? [work] : inherit();
  return kinds?.length ? { work: kinds } : {};
}

export type CardWork = Exclude<WorkKind, "check" | "ask">;

export function isCardWork(value: unknown): value is CardWork {
  return isWorkKind(value) && value !== "check" && value !== "ask";
}

export function workRefusal(value: string): string {
  return `"${value}" cannot be a card kind. Choose design, code or setup. Run checks now and ask or send messages directly. See card.md, What is a card.`;
}

export function workTag(work: CardWork): string {
  return `Work: ${work}`;
}

export const reserved = (tag: string) => /^work:/i.test(tag.trim());

export function withWork(tags: string[], work: CardWork): string[] {
  if (workOf(tags).work === work) return tags;
  return [...tags.filter(tag => !reserved(tag)), workTag(work)];
}

export function workOf(tags: readonly string[]): { work?: CardWork; problem?: string } {
  const names = tags.filter(reserved);
  let work: CardWork | undefined;
  for (const name of names) {
    const kind = name.trim().slice("Work:".length).trim().toLowerCase();
    if (!isCardWork(kind)) return { problem: workRefusal(name) };
    work = kind;
  }
  if (names.length > 1) return { problem: `Choose only one work kind. Found ${names.join(", ")}.` };
  return work ? { work } : {};
}
