import { reply, type PushOutcome } from "../core/remote-push";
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

export function atomicPush(result: RunResult, refs: readonly string[], board: string, uncertain: string, claims: readonly string[] = []): PushOutcome {
  if (staleSpecLease(result, refs, board)) return { kind: "refused" };
  const outcomes = refs.map(pair => {
    const ref = pair.slice(pair.indexOf(":") + 1);
    return { ref, outcome: reply(result, ref) };
  });
  if (outcomes.some(({ ref, outcome }) => claims.includes(ref) && outcome.kind === "conflict"))
    return { kind: "failed", reason: "Work assigned during publication" };
  for (const { outcome } of outcomes) {
    if (outcome.kind === "denied") return { kind: "failed", reason: outcome.reason };
  }
  return outcomes.length && outcomes.every(({ outcome }) => outcome.kind === "confirmed")
    ? { kind: "pushed" } : { kind: "offline", reason: uncertain };
}
