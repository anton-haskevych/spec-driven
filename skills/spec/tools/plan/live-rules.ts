export interface WorkflowRun {
  id: number;
  workflow: number;
  name: string;
  started: number;
  result: "pending" | "success" | "failure" | "cancelled" | "other";
  containsMergeOnDefault?: true;
}

type Decision = { kind: "pending" | "live" } | { kind: "failed"; workflows: string[] };

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const TEN_MINUTES = 10 * MINUTE;

// When to ask again about a release that isn't over. It goes by the age of the merge, so nobody counts tries, and one that is
// stuck is asked less and less. A merge whose time nobody knows is an old one: GitHub's lists have the recent ones.
export function nextLook(checked: number, merged: number | undefined): number {
  const age = merged === undefined ? DAY : checked - merged;
  if (age < HOUR) return checked + MINUTE / 2;
  return checked + (age < DAY ? 5 * MINUTE : HOUR);
}

export function releaseDecision(runs: readonly WorkflowRun[] | undefined, merged: number | undefined, now: number, later: readonly WorkflowRun[] = []): Decision {
  if (!runs) return { kind: "pending" };
  if (!runs.length) return { kind: merged !== undefined && now - merged >= TEN_MINUTES ? "live" : "pending" };
  const failed = runs.filter(run => {
    if (run.result === "success" || run.result === "pending") return false;
    return run.result === "other" || !later.some(next => next.workflow === run.workflow && next.started > run.started
      && next.result === "success" && next.containsMergeOnDefault);
  });
  if (failed.length) return { kind: "failed", workflows: [...new Set(failed.map(run => run.name))] };
  return { kind: runs.some(run => run.result === "pending") ? "pending" : "live" };
}
