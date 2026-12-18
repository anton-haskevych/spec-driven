import { locationOf, type Reference } from "./references";
import { splitAtBudget } from "./text";

export interface CodeMapSlice {
  rows: string[];
  filtered: boolean;
  uncertain: boolean;
}

export function codeMapForPhase(codeMap: string, phaseEntry: string, phaseId?: string): CodeMapSlice {
  const rows: string[] = [];
  const matching: string[] = [];
  let uncertain = false;
  let hasHeader = false;
  let external = false;
  const mentions = (line: string) => phaseId && line.toLowerCase().split(/[^a-z0-9.]+/).some(word => word.replace(/\.$/, "") === phaseId.toLowerCase());
  for (const line of codeMap.split("\n")) {
    if (/^#{1,2}\s/.test(line)) external = /^##\s+External references\s*$/i.test(line);
    if (!line.trimStart().startsWith("|")) {
      if (mentions(line)) matching.push(line.trim());
      else if (phaseId && line.trim() && !line.startsWith("#")) uncertain = true;
      if (!external && (line.includes("|") || /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(line))) uncertain = true;
      continue;
    }
    const cell = /^\s*\|([^|]*)\|/.exec(line)?.[1]?.trim();
    if (cell === undefined) {
      uncertain = true;
      continue;
    }
    if (/^(?:files?|paths?)$/i.test(cell)) {
      hasHeader = true;
      continue;
    }
    if (/^:?-+:?$/.test(cell)) continue;
    const paths = Array.from(cell.matchAll(/`([^`]+)`/g), (match) => match[1] ?? "");
    if (!paths.length || /[`/]|\.\w+/.test(cell.replace(/`[^`]+`/g, ""))) uncertain = true;
    rows.push(line.trim());
    if (mentions(line) || paths.some((path) => phaseEntry.includes(path) || phaseEntry.includes(basename(path)))) matching.push(line.trim());
  }
  const filtered = matching.length > 0;
  return { rows: filtered ? matching : rows, filtered, uncertain: uncertain || (!hasHeader && !rows.length && !!codeMap.trim()) };
}

export function codeMapBlock(map: Reference, phaseEntry: string | undefined, phaseId?: string): string {
  if (map.text === undefined) return `### Code map\nMissing — optional ${locationOf(map)}. Locate affected code in recon.`;
  const slice = codeMapForPhase(map.text, phaseEntry ?? "", phaseId);
  const scope = slice.filtered ? "rows this phase names" : "no rows matched this phase, full table";
  const { shown, omitted } = splitAtBudget(slice.rows, phaseId ? Infinity : 3000, String);
  const partial = slice.uncertain || omitted.length || phaseEntry === undefined;
  const status = partial ? "Partial — inspect code-map.md" : "Complete — code-map.md";
  return `### Code map (${scope})\n${status}\n${shown.join("\n") || (partial ? "(no rows shown)" : "(empty)")}`;
}

function basename(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}
