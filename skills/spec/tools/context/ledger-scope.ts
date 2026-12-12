import { inspectIndex } from "../core/ledger-index";
import { comparePhaseIds, samePhase } from "../core/phase-title";

export interface LedgerRow {
  file: string;
  tags: string[];
  line: string;
  superseded: boolean;
}

export interface ParsedIndex {
  rows: LedgerRow[];
  unparsed: number;
}

const TAGS = /^[—–-]+\s*\[([^\]]*)\]/;
const PHASE_TOKEN = /^(?:phase\s+)?(\S+?)(\+)?$/;
const ALWAYS = new Set(["general", "load-bearing"]);

export function parseLedgerIndex(index: string): ParsedIndex {
  const rows: LedgerRow[] = [];
  const indexRows = inspectIndex(index);
  let unparsed = indexRows.unparsed;
  for (const row of indexRows.rows) {
    if (row.superseded) continue;
    const tags = TAGS.exec(row.tail)?.[1]?.split(",").map((tag) => tag.trim().toLowerCase());
    if (!tags || !knownScope(tags)) unparsed++;
    if (tags) rows.push({ file: row.file, tags, line: row.line, superseded: row.superseded });
  }
  return { rows, unparsed };
}

function knownScope(tags: string[]): boolean {
  let inPhaseList = false;
  return tags.every((tag) => {
    if (ALWAYS.has(tag)) return true;
    if (tag.startsWith("phase ")) inPhaseList = true;
    return inPhaseList && /^(?:phase\s+)?\d+(?:\.\d+)*[a-z]*(?:-[\w-]+)?\+?$/.test(tag);
  });
}

export function rowsForPhase(rows: readonly LedgerRow[], phaseId: string): LedgerRow[] {
  const matching = rows.filter((row) => !row.superseded && appliesTo(row.tags, phaseId));
  return matching.toSorted((a, b) => priority(a) - priority(b));
}

export function priority(row: LedgerRow): number {
  if (row.tags.includes("load-bearing")) return 0;
  return row.tags.includes("general") ? 2 : 1;
}

function appliesTo(tags: readonly string[], phaseId: string): boolean {
  if (tags.some((tag) => ALWAYS.has(tag))) return true;
  let inPhaseList = false;
  for (const tag of tags) {
    if (tag.startsWith("phase")) inPhaseList = true;
    const match = inPhaseList ? PHASE_TOKEN.exec(tag) : null;
    if (match?.[1] && phaseMatches(match[1], match[2] === "+", phaseId)) return true;
  }
  return false;
}

function phaseMatches(value: string, openEnded: boolean, phaseId: string): boolean {
  if (!openEnded) return samePhase(value, phaseId);
  const order = comparePhaseIds(value, phaseId);
  return order !== undefined && order <= 0;
}
