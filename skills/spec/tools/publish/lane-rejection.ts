import type { RunResult } from "../core/run";

// An atomic push may reject the sibling updates only because the spec lease lost.
export function staleSpecLease(result: RunResult, refs: readonly string[], specRef: string) {
  if (result.code !== 1 || !refs.length) return false;
  const rows = result.stdout.trimEnd().split("\n");
  if (!rows.shift()?.startsWith("To ") || rows.pop() !== "Done" || rows.length !== refs.length) return false;
  const pending = new Set(refs);
  let stale = false;
  for (const row of rows) {
    const [flag, update, summary, ...extra] = row.split("\t");
    if (flag !== "!" || !update || extra.length || !pending.delete(update)) return false;
    if (update.endsWith(":" + specRef)) {
      if (summary !== "[rejected] (stale info)") return false;
      stale = true;
    } else if (summary !== "[rejected] (atomic push failed)") return false;
  }
  return stale && !pending.size;
}
