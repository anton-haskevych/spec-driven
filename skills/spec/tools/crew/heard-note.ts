import { isRecord, stringField } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Heard } from "./rules/heard";

// `run_notes.told`: what the overseer of a crew has heard, as text.

export function heardIn(text: string | undefined): Heard | undefined {
  const saved = text === undefined ? undefined : parseJson(text);
  if (!isRecord(saved)) return undefined;
  const list = (key: string) => { const value = saved[key]; return Array.isArray(value) ? value.filter((each) => typeof each === "string") : []; };
  const reviews = stringField(saved, "reviews");
  return { by: stringField(saved, "by") ?? "", left: list("left"), open: list("open"), ...(reviews !== undefined && { reviews }), ...(saved.news === true && { news: true }), ...(saved.retry === true && { retry: true }) };
}

// Leaves word that something waits, from somebody who can't say what.
export const withNews = (told: string | undefined, by: string): string => JSON.stringify({ left: [], open: [], by, ...heardIn(told), news: true });
