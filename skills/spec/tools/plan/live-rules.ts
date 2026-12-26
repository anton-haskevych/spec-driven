export interface WorkflowRun {
  id: number;
  workflow: number;
  name: string;
  started: number;
  result: "pending" | "success" | "failure" | "cancelled" | "other";
  containsMergeOnDefault?: true;
}

type Decision = { kind: "pending" | "live" } | { kind: "failed"; workflows: string[] };

const TEN_MINUTES = 600_000;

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
