import type { PrDoc } from "./docs/pr-doc";

// A spec's PR documents, and when each PR was merged. A document knows only the day. They go together, so nobody who tells new
// work from shipped work can forget the time.
export interface SpecPrs {
  docs: readonly PrDoc[];
  // By PR number, for the PRs that this computer has seen.
  mergedAt: ReadonlyMap<number, string>;
}

export const specPrs = (docs: readonly PrDoc[], mergedAt: SpecPrs["mergedAt"] = new Map()): SpecPrs => ({ docs, mergedAt });

export const NO_PRS = specPrs([]);
