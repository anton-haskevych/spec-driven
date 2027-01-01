import type { RestartPorts } from "../trees/restart-merged";

// A branch without a merged PR. Placement asks that once and nothing more.
export const notMerged: Omit<RestartPorts, "fetchPublished"> = {
  missingMerge: () => undefined,
  contains: () => { throw new Error("must not look for a merge"); },
  fetchShipped: () => { throw new Error("must not fetch a PR"); },
  moveToRestart: () => { throw new Error("must not restart"); },
};
