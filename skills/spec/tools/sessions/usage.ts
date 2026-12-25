import { closeSync, openSync, readSync, statSync } from "node:fs";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";

export interface TailChunk {
  text: string;
  whole: boolean;
}

export type TailReader = (bytes: number) => TailChunk;

// A 700K session's transcript is ~6 MB, and one screenshot result line can pass 256 KB.
const TAIL_STEPS = [256 * 1024, 1024 * 1024, 4 * 1024 * 1024];
// For something that is certainly in there and may be far back.
export const WHOLE_FILE = [...TAIL_STEPS, 64 * 1024 * 1024, Infinity];

// The last row that says it, read from the end in growing steps.
export function lastInTail<T>(read: TailReader, valueOf: (line: string) => T | undefined, steps: readonly number[] = TAIL_STEPS): T | undefined {
  for (const bytes of steps) {
    const chunk = read(bytes);
    const found = lastLine(chunk.whole ? chunk.text : withoutCutLine(chunk.text), valueOf);
    if (found !== undefined || chunk.whole) return found;
  }
  return undefined;
}

// One API message repeats its usage on every content-block line, so the last line is the count: never a sum.
export const lastContextTokens = (read: TailReader): number | undefined => lastInTail(read, contextTokensOf);

export function fileTail(path: string): TailReader {
  return (bytes) => {
    const size = statSync(path).size;
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    const fd = openSync(path, "r");
    try {
      readSync(fd, buffer, 0, buffer.length, start);
    } finally {
      closeSync(fd);
    }
    return { text: buffer.toString("utf8"), whole: start === 0 };
  };
}

function withoutCutLine(text: string): string {
  const newline = text.indexOf("\n");
  return newline < 0 ? "" : text.slice(newline + 1);
}

function lastLine<T>(text: string, valueOf: (line: string) => T | undefined): T | undefined {
  const lines = text.split("\n");
  for (let index = lines.length - 1; index >= 0; index--) {
    const value = valueOf(lines[index] ?? "");
    if (value !== undefined) return value;
  }
  return undefined;
}

function contextTokensOf(raw: string): number | undefined {
  if (!raw.includes('"usage"')) return undefined;
  const entry = parseJson(raw);
  if (!isRecord(entry) || entry.type !== "assistant" || entry.isSidechain === true) return undefined;
  const usage = isRecord(entry.message) ? entry.message.usage : undefined;
  if (!isRecord(usage)) return undefined;
  const total = count(usage.input_tokens) + count(usage.cache_creation_input_tokens) + count(usage.cache_read_input_tokens);
  return total > 0 ? total : undefined;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
