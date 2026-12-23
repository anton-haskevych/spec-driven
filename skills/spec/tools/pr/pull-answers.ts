import { isRecord } from "../core/frontmatter";
import { toPrRows, type PrRow } from "./checks/rollup";
import type { PrLists } from "./gh-lists";

// What GitHub said about one PR, in the JSON of `gh pr list`, and the same as a row. CI is only in the JSON.
export interface PullAnswer {
  row: Omit<PrRow, "checks">;
  json: Record<string, unknown>;
}

export function pullAnswer(json: Record<string, unknown>): PullAnswer | undefined {
  const [row] = toPrRows([], [json], []);
  return row && { row, json };
}

// `unlisted`: open PRs that only the second list has. That one says nothing about reviews and labels, so they need a
// question of their own.
export function answersOf({ open, recent }: PrLists): { answers: PullAnswer[]; unlisted: number[] } {
  const opened = open.flatMap((json) => (isRecord(json) ? pullAnswer({ ...json, state: "OPEN" }) ?? [] : []));
  const known = new Set(opened.map(({ row }) => row.number));
  const others = recent.flatMap((json) => (isRecord(json) ? pullAnswer(json) ?? [] : [])).filter(({ row }) => !known.has(row.number));
  return {
    answers: [...opened, ...others.filter(({ row }) => row.state !== "OPEN")],
    unlisted: others.filter(({ row }) => row.state === "OPEN").map(({ row }) => row.number),
  };
}
