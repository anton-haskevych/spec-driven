import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import type { Instruction } from "../rules/instructions";

// The file an overseer writes for `crew note`, checked field by field. A misspelled field would lose what it says.

export interface KeptNote extends Pick<Instruction, "kind" | "spec" | "phase" | "forWorkers" | "why" | "replaces" | "saidIn"> {
  words?: string;
  meaning?: string;
}

export interface Note {
  keep: KeptNote[];
  end: string[];
  nothingToKeep: string[];
}

const FIELDS = ["kind", "words", "meaning", "why", "spec", "phase", "forWorkers", "replaces", "saidIn"];

class Wrong extends Error {}

export function readNote(text: string): Result<Note> {
  const note = parseJson(text);
  try {
    if (!isRecord(note)) throw new Wrong("the file holds no JSON object");
    onlyThese(note, ["keep", "end", "nothingToKeep"], "the note");
    const { keep = [] } = note;
    if (!Array.isArray(keep)) throw new Wrong("keep is not a list");
    return { ok: true, value: { keep: keep.map(keptNote), end: textsIn(note, "end"), nothingToKeep: textsIn(note, "nothingToKeep") } };
  } catch (error) {
    if (error instanceof Wrong) return { ok: false, reason: error.message };
    throw error;
  }
}

function keptNote(row: unknown, index: number): KeptNote {
  const name = `keep ${index + 1}`;
  if (!isRecord(row)) throw new Wrong(`${name} is no object`);
  onlyThese(row, FIELDS, name);
  const { kind = "instruction", forWorkers } = row;
  if (kind !== "instruction" && kind !== "promise") throw new Wrong(`${name}: kind is instruction or promise`);
  const words = textIn(row, "words"), meaning = textIn(row, "meaning"), why = textIn(row, "why"), spec = textIn(row, "spec"), phase = textIn(row, "phase"), saidIn = textsIn(row, "saidIn");
  if (phase !== undefined && !isPhaseId(phase)) throw new Wrong(`${name}: ${phase} is no phase`);
  if (kind === "promise" && (words === undefined || forWorkers === true)) throw new Wrong(`${name}: a promise needs its words, and workers never read it`);
  if (kind === "instruction") {
    if (!saidIn.length) throw new Wrong(`${name}: saidIn names no message. Only what a person said is an instruction`);
    if (meaning === undefined) throw new Wrong(`${name}: meaning is missing, your one-line reading of it`);
    if (typeof forWorkers !== "boolean") throw new Wrong(`${name}: say with forWorkers true or false whether workers read it too`);
  }
  return { kind, replaces: textsIn(row, "replaces"), saidIn, ...(forWorkers === true && { forWorkers }), ...(words !== undefined && { words }), ...(meaning !== undefined && { meaning }),
    ...(why !== undefined && { why }), ...(spec !== undefined && { spec }), ...(phase !== undefined && { phase: normalizePhaseHint(phase) }) };
}

function onlyThese(row: Record<string, unknown>, fields: readonly string[], name: string): void {
  const other = Object.keys(row).find((field) => !fields.includes(field));
  if (other !== undefined) throw new Wrong(`${name} has no field ${other}. It takes ${fields.join(", ")}`);
}

function textIn(row: Record<string, unknown>, field: string): string | undefined {
  const value = row[field];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim()) throw new Wrong(`${field} is no text`);
  return value;
}

function textsIn(row: Record<string, unknown>, field: string): string[] {
  const value = row[field] ?? [];
  if (!Array.isArray(value) || !value.every((each) => typeof each === "string" && each)) throw new Wrong(`${field} is no list of ids`);
  return value;
}
