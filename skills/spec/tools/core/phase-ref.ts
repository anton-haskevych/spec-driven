import { phaseInRange, samePhase } from "./phase-title";

const RANGE = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/;

// `<spec>`, `<spec>#<phase>` or `<spec>#<from>-<to>`.
export function parseRef(raw: string): { target: string; phases?: string } {
  const [target = "", phases] = raw.split("#", 2).map((part) => part.trim());
  return phases ? { target, phases } : { target };
}

export function phasesInRef(ref: string, phaseIds: readonly string[]): string[] {
  const exact = phaseIds.filter((id) => samePhase(id, ref));
  if (exact.length > 0) return exact;
  const range = RANGE.exec(ref);
  if (!range) return [];
  const [, from = "", to = ""] = range;
  return phaseIds.filter((id) => phaseInRange(id, from, to));
}

export function normalizedRef(raw: string): string {
  return raw.trim().replace(/^phase\s+/i, "").replace(/\s*#\s*/g, "#");
}
