import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { sectionLines, withSection } from "../core/markdown-sections";

const HANDLED = "Handled changes";
export type Facts = Map<string, string>;
export const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function handledChanges(text: string, generation: string): Facts {
  const saved = parseJson(sectionLines(text, HANDLED)[0] ?? "");
  if (!isRecord(saved) || saved.generation !== generation || !isRecord(saved.facts)) return new Map();
  const facts: Facts = new Map();
  for (const [key, value] of Object.entries(saved.facts)) if (typeof value === "string") facts.set(key, value);
  return facts;
}

export function withHandledChanges(text: string, generation: string, facts: Facts) {
  return withSection(text, HANDLED, [JSON.stringify({ generation, facts: Object.fromEntries(facts) })]);
}

export function changeReason(before: Facts, now: Facts) {
  for (const [key, value] of now) if (before.get(key) !== value) return key + " changed";
  for (const key of before.keys()) if (!now.has(key)) return key + " cleared";
}
