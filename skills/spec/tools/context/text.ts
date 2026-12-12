export function truncate(text: string, limit: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > limit ? `${flat.slice(0, limit - 1).trimEnd()}…` : flat;
}

export function clip(text: string, limit: number, where: string): string {
  if (text.length <= limit) return text.trimEnd();
  return `${text.slice(0, limit).trimEnd()}\n\n[clipped at ${limit} characters; read ${where} for the rest]`;
}

export function kilobytes(text: string): string {
  return `${Math.max(1, Math.round(text.length / 1024))} KB`;
}

export function splitAtBudget<T>(rows: readonly T[], limit: number, line: (row: T) => string) {
  let used = 0;
  const cut = rows.findIndex((row, index) => {
    used += line(row).length + (index ? 1 : 0);
    return used > limit;
  });
  return cut < 0 ? { shown: rows, omitted: [] } : { shown: rows.slice(0, cut), omitted: rows.slice(cut) };
}

export function fileBlock(text: string | undefined, limit: number, location: string): string {
  if (text === undefined) return `Missing — check ${location}. Stop until available.`;
  const label = text.length > limit ? `Partial — read ${location} in full` : `Complete — ${location}`;
  return `${label}\n${text.slice(0, limit).trimEnd()}`;
}
