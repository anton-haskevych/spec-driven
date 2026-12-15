import type { Finding } from "./debt-scan";

export interface Measurement {
  source: string;
  path: string;
  ms: number;
  caller?: string;
  failed?: boolean;
}

const TITLE = "# Test cost review";
const HELP = "Edit the checkbox and indented notes. Record the final decision in the phase handoff. Site counts never multiply elapsed time.";
const PROMPT = "  Disposition pending · Risk TBD · Surviving protection TBD · Before/after evidence TBD";
const ROW = /^- (\[([ xX])\]|Retired) `([a-f0-9]{16})` (.+)$/;

interface Decision {
  checked: boolean;
  retired: boolean;
  summary: string;
  notes: string[];
}

function decisions(previous: string) {
  const saved = new Map<string, Decision>();
  let row: Decision | undefined;
  for (const line of previous.split(/\r?\n/)) {
    if (!line || line === TITLE || line === HELP || line.startsWith("## ")) continue;
    if (row && line.startsWith("  ")) {
      row.notes.push(line);
      continue;
    }
    const match = ROW.exec(line);
    if (!match || saved.has(match[3]!)) throw Error(`Ambiguous checklist row. Preserve and reconcile notes first: ${line}`);
    row = { checked: match[2]?.toLowerCase() === "x", retired: match[1] === "Retired", summary: match[4]!, notes: [] };
    saved.set(match[3]!, row);
  }
  return saved;
}

function measurementsFor(item: Finding, sources: Map<string, Measurement[]>) {
  const evidence: string[] = [];
  const scores: number[] = [0];
  for (const [source, times] of sources) {
    const exact = times.find(m => m.path === item.path && m.caller === item.caller);
    const bound = exact ?? times.find(m => !m.caller && (m.path === item.path || item.tests.includes(m.path)));
    scores.push(bound?.ms ?? -1);
    if (bound) {
      if (bound.failed) scores[0] = 1;
      const scope = exact ? "case" : "file upper bound";
      const via = bound.path === item.path ? "" : ` (${bound.path})`;
      const failure = bound.failed ? (exact ? " (case failed)" : " (file has failures)") : "";
      evidence.push(`${source} ${+bound.ms.toFixed(2)}ms ${scope}${via}${failure}`);
    }
  }
  return { scores, evidence: evidence.join(" · ") || "Unmeasured" };
}

function singleLine(value: string) {
  return value.replace(/[\r\n]+/g, " ").replaceAll("`", "'");
}

export function renderChecklist(scan: readonly Finding[], previous = "", measurements: readonly Measurement[] = []): string {
  const saved = decisions(previous);
  const sources = Map.groupBy(measurements, m => m.source);
  for (const times of sources.values()) times.sort((a, b) => Number(!!b.failed) - Number(!!a.failed) || b.ms - a.ms);
  const rows = [...Map.groupBy(scan, item => item.key)].map(([key, sites]) => {
    const item = sites[0]!;
    const id = Bun.SHA256.hash(key, "hex").slice(0, 16);
    const { scores, evidence } = measurementsFor(item, sources);
    const group = `${item.blocking ? "Locked" : "Advisory"} · ${item.rule} · ${item.path}`;
    const tests = item.tests.length === 1 && item.tests[0] === item.path ? "same file" : item.tests.join(", ") || "trace caller";
    const confidence = item.blocking ? "structural match" : "review lead";
    const summary = singleLine(`${item.rule} ×${sites.length} · ${item.path}:${item.line} · ${item.caller} · ${item.operation} · Tests ${tests} · ${evidence} · ${confidence}`);
    return { id, group, summary, scores, key, blocking: item.blocking };
  });
  function rank(a: typeof rows[number], b: typeof rows[number]) {
    for (let i = 0; i < a.scores.length; i++) {
      const difference = b.scores[i]! - a.scores[i]!;
      if (difference) return difference;
    }
    return Number(b.blocking) - Number(a.blocking);
  }
  rows.sort((a, b) => rank(a, b) || a.key.localeCompare(b.key));
  const batches = [...Map.groupBy(rows, row => row.group)];
  const lines = [TITLE, "", HELP];
  const seen = new Set<string>();
  batches.sort(([, left], [, right]) => rank(left[0]!, right[0]!) || left.length - right.length);
  for (const [group, batch] of batches) {
    lines.push("", `## ${singleLine(group)}`, "");
    for (const { id, summary } of batch) {
      if (seen.has(id)) throw Error(`Ambiguous checklist ID ${id}`);
      seen.add(id);
      const old = saved.get(id);
      lines.push(`- [${old?.checked ? "x" : " "}] \`${id}\` ${summary}`, ...(old?.notes.length ? old.notes : [PROMPT]));
      saved.delete(id);
    }
  }
  const retired = [...saved].filter(([, row]) => row.retired || row.checked || row.notes.join("\n") !== PROMPT);
  if (retired.length) lines.push("", "## Removed sites with decisions", "");
  for (const [id, row] of retired) lines.push(`- Retired \`${id}\` ${row.summary}`, ...row.notes);
  return lines.join("\n") + "\n";
}
