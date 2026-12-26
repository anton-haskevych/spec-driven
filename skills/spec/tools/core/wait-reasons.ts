import { normalizedRef } from "./phase-ref";
import { prerequisiteRefs, type PhaseEdges } from "./phase-edges";
import { isRecord } from "./frontmatter";

export type WaitReasons = Record<string, string>;

export function readReasons(value: unknown): WaitReasons | undefined {
  if (!isRecord(value)) return;
  const pairs = Object.entries(value).flatMap(([key, line]) => {
    const ref = normalizedRef(key);
    return ref && typeof line === "string" && line.trim() && !/[\r\n]/.test(line) ? [[ref, line.trim()]] : [];
  });
  return pairs.length ? Object.fromEntries(pairs) : undefined;
}

export function validReasons(value: unknown): value is WaitReasons {
  if (!isRecord(value)) return false;
  const read = readReasons(value);
  return Object.keys(value).length === Object.keys(read ?? {}).length;
}

type Waits = Pick<PhaseEdges, "needs" | "needsMerged" | "needsDeployed">;

export function keptReasons(waits: Waits, before?: WaitReasons, added?: WaitReasons) {
  const refs = new Set(prerequisiteRefs(waits));
  const kept = Object.entries(before ?? {}).filter(([ref]) => refs.has(ref));
  return readReasons({ ...Object.fromEntries(kept), ...added });
}

export function waitDetail(phase: { why?: WaitReasons }, ref: string): string {
  const line = phase.why?.[normalizedRef(ref)];
  return typeof line === "string" && line.trim() ? " · " + line.trim() : "";
}
