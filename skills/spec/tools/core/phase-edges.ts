import { normalizedRef } from "./phase-ref";
import type { FrontmatterData } from "./frontmatter";

export interface PhaseEdges {
  declared: boolean;
  needs: string[];
  needsMerged: string[];
  needsDeployed: string[];
  sameFilesAs: string[];
  pr?: string;
}

export const EDGE_KEYS = ["needs", "needs-merged", "needs-deployed", "same-files-as", "pr"];

export function parsePhaseEdges(data: FrontmatterData | undefined): PhaseEdges {
  if (!data) return { declared: false, needs: [], needsMerged: [], needsDeployed: [], sameFilesAs: [] };
  const pr = data.pr;
  return {
    declared: EDGE_KEYS.some((key) => key in data),
    needs: refList(data.needs),
    needsMerged: refList(data["needs-merged"]),
    needsDeployed: refList(data["needs-deployed"]),
    sameFilesAs: refList(data["same-files-as"]),
    pr: typeof pr === "string" || typeof pr === "number" ? String(pr) : undefined,
  };
}

function refList(value: unknown): string[] {
  const items = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return items
    .filter((item) => typeof item === "string" || typeof item === "number")
    .map((item) => normalizedRef(String(item)))
    .filter((item) => item !== "" && item.toLowerCase() !== "none");
}

export type WaitsUntil = "completed" | "merged" | "deployed";

export interface Prerequisite {
  ref: string;
  until: WaitsUntil;
}

type PrerequisiteLists = { needs: readonly string[]; needsMerged?: readonly string[]; needsDeployed?: readonly string[] };

// `needs` overrides the declared list where a linear spec implies its order. same-files-as is order, not a prerequisite.
export function prerequisites(edges: PrerequisiteLists, needs = edges.needs): Prerequisite[] {
  const until = (kind: WaitsUntil, refs: readonly string[] = []) => refs.map((ref): Prerequisite => ({ ref, until: kind }));
  return [...until("completed", needs), ...until("merged", edges.needsMerged), ...until("deployed", edges.needsDeployed)];
}

export function prerequisiteRefs(edges: PrerequisiteLists, needs?: readonly string[]): string[] {
  return prerequisites(edges, needs).map(({ ref }) => ref);
}

type NeedsOf = (id: string) => readonly string[] | undefined;

// The needs loop through `start` and back, e.g. ["3", "5", "3"]; refs that aren't phases are skipped.
export function needsCycle(needsOf: NeedsOf, start: string): string[] | undefined {
  const loop = walk(needsOf, start, start, new Set());
  return loop ? [start, ...loop] : undefined;
}

function walk(needsOf: NeedsOf, start: string, current: string, visited: Set<string>): string[] | undefined {
  for (const next of needsOf(current) ?? []) {
    if (next === start) return [start];
    if (visited.has(next) || needsOf(next) === undefined) continue;
    visited.add(next);
    const rest = walk(needsOf, start, next, visited);
    if (rest) return [next, ...rest];
  }
  return undefined;
}
