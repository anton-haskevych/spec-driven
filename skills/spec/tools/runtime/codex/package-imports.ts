import { posix } from "node:path";

const RELATIVE_IMPORT = /\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"'\n]+)["']/g;

// A parser costs 800 ms on every command. A test compares this scan with Bun's own graph.
export function importedFiles(file: string, source: string): string[] {
  const folder = posix.dirname(file);
  return [...source.matchAll(RELATIVE_IMPORT)].map(([, path = ""]) =>
    posix.join(folder, posix.extname(path) ? path : path + ".ts"));
}
