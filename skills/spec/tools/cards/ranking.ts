import { compareSchedule, isOverdue, type Schedule } from "../core/schedule";
import type { CardDoc } from "./card-doc";

export function isUnranked(card: CardDoc): boolean {
  return card.status === "open" && !card.priority && !card.due && card.commitment !== "promised" &&
    !card.assignee && !card.coveredBy.length;
}

export function pileLabel(count: number): string {
  return `Not ranked (${count})`;
}

export function pileLine(count: number): string {
  return `${pileLabel(count)} ▸ card list --unranked`;
}

type CardSchedule = Pick<Schedule, "priority" | "due">;

function displaySchedule(card: CardSchedule, today: string): CardSchedule {
  return !card.priority && isOverdue(card.due, today) ? { priority: "p1", due: card.due } : card;
}

export function compareCards(a: CardSchedule, b: CardSchedule, today: string): number {
  return compareSchedule(displaySchedule(a, today), displaySchedule(b, today));
}
