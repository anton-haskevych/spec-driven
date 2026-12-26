import { isRecord, stringField } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Worker } from "./rules/crews";
import { leftMark, type Heard } from "./rules/heard";

// `run_notes.told`: what the overseer of a crew has heard, as text.

export function heardIn(text: string | undefined): Heard | undefined {
  const saved = text === undefined ? undefined : parseJson(text);
  if (!isRecord(saved)) return undefined;
  const list = (key: string) => { const value = saved[key]; return Array.isArray(value) ? value.filter((each) => typeof each === "string") : []; };
  const reviews = stringField(saved, "reviews"), stood = stringField(saved, "stood"), standstill = stringField(saved, "standstill");
  return { by: stringField(saved, "by") ?? "", left: list("left"), open: list("open"), ...(reviews !== undefined && { reviews }), ...(stood !== undefined && { stood }), ...(standstill !== undefined && { standstill }), ...(saved.news === true && { news: true }), ...(saved.retry === true && { retry: true }),
    ...(Array.isArray(saved.approvals) && { approvals: list("approvals") }), ...(typeof saved.at === "number" && { at: saved.at }) };
}

// For a crew whose overseer heard about these before anybody noted it.
export const heardAbout = (left: readonly Worker[]): string => JSON.stringify({ by: "", left: left.map(leftMark), open: [] } satisfies Heard);

// Leaves word that something waits, from somebody who can't say what.
export const withNews = (told: string | undefined, by: string): string => JSON.stringify({ left: [], open: [], by, ...heardIn(told), news: true });
