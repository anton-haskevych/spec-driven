import { parseLedgerIndex, priority, rowsForPhase, type LedgerRow } from "./ledger-scope";
import { locationOf, type Reference } from "./references";
import { splitAtBudget } from "./text";

const LEDGER_LIMIT = 6000;

export function ledgerBlock(index: Reference, phaseId: string): string {
  if (index.text === undefined) return `### Ledger\nMissing (no ${locationOf(index)}) — check the spec layout before proceeding.`;
  const { rows, unparsed } = parseLedgerIndex(index.text);
  const matching = rowsForPhase(rows, phaseId);
  const { shown, omitted } = splitAtBudget(matching, LEDGER_LIMIT, (row) => row.line);
  const partial = omitted.length || unparsed;
  const body = shown.map((row) => row.line).join("\n");
  return [
    `### Ledger rows for phase ${phaseId} — ${partial ? "Partial" : "Complete"} (${shown.length} shown of ${matching.length} matching)`,
    "Linked entries — open applicable decisions in ledger/ or at their project paths.",
    ...(omitted.length ? omittedRows(omitted, LEDGER_LIMIT - body.length) : []),
    ...(unparsed ? [`${unparsed} unparsed rows require inspection.`] : []),
    ...(partial ? [`Inspect ledger/INDEX.md for phase ${phaseId}, load-bearing and general rows. Skip superseded entries.`] : []),
    body || (partial ? "" : "(no rows apply)"),
  ].filter(Boolean).join("\n");
}

function omittedRows(rows: readonly LedgerRow[], remaining: number): string[] {
  const groups = Object.groupBy(rows, priority);
  const count = `Omitted ${groups[0]?.length ?? 0} load-bearing, ${groups[1]?.length ?? 0} phase, ${groups[2]?.length ?? 0} general.`;
  const names = rows.filter((row) => priority(row) !== 2).map((row) => `${row.file} [${row.tags.join(", ")}]`).join(", ");
  return names && names.length + 1 <= remaining ? [count, names] : [count];
}
