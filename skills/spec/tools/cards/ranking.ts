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
