import type { Result } from "../../core/result";
import type { Bucket, Check, CommitRun, PrView } from "./types";
import { checksVerdict, type CheckRules, type Verdict } from "./verdict";

const UNFINISHED: ReadonlySet<Bucket> = new Set(["queued", "running"]);
const SHORT_SHA = 7;

// A re-run takes its run's checks off the PR for a moment, and a job is listed only once the jobs it needs are done.
// What is left can all read passed or lack a required check, so the list is held against the runs of its commit before
// anyone acts on it.
export function withUnlistedRuns(view: PrView, rules: CheckRules, readRuns: (sha: string) => Result<CommitRun[]>): PrView {
  if (view.state !== "OPEN" || !restsOnAFullList(checksVerdict(view.checks, rules))) return view;
  const runs = readRuns(view.headRefOid);
  const missing = runs.ok ? unlistedRuns(view.checks, runs.value) : [`runs of ${view.headRefOid.slice(0, SHORT_SHA)} (gh: ${runs.reason})`];
  return missing.length === 0 ? view : { ...view, checks: [...view.checks, ...missing.map(queuedCheck)] };
}

function restsOnAFullList(verdict: Verdict): boolean {
  return verdict.kind === "green" || (verdict.kind === "none" && verdict.reason === "required");
}

function unlistedRuns(checks: readonly Check[], runs: readonly CommitRun[]): string[] {
  const waitedOn = new Set(checks.filter((check) => UNFINISHED.has(check.bucket)).map((check) => check.runId));
  return runs.filter((run) => run.status !== "completed" && !waitedOn.has(run.id)).map((run) => `run ${run.id} (its checks are not listed yet)`);
}

function queuedCheck(name: string): Check {
  return { name, bucket: "queued", workflow: "", link: "" };
}
