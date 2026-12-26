import { firstLine } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { parseJson } from "../core/json";
import { toCommitRuns, toJobs, toPrView, toRunDetail, toWorkflowId, toWorkflowRuns } from "./gh-records";
import type { CommitRun, Job, PrView, RunDetail, WorkflowRun } from "./checks/types";


export interface GhClient {
  prView(target?: number | string): Result<PrView>;
  runWorkflowId(runId: number): Result<number>;
  runJobs(runId: number): Result<Job[]>;
  run(runId: number): Result<RunDetail>;
  jobLog(jobId: number): Result<string>;
  branchRuns(branch: string, workflowId: number, limit: number): Result<WorkflowRun[]>;
  commitRuns(sha: string): Result<CommitRun[]>;
}

export const GH_CALL_BUDGET = 30;
export const PR_FIELDS = "number,state,isDraft,mergeable,mergeStateStatus,headRefOid,headRefName,baseRefName,isCrossRepository,url,mergeCommit,mergedAt,closedAt,statusCheckRollup";
const RUN_FIELDS = "databaseId,conclusion,createdAt";
const RUN_DETAIL_FIELDS = "status,conclusion,attempt,jobs";
const COMMIT_RUN_FIELDS = "databaseId,status,conclusion";
const COMMIT_RUN_LIMIT = "50";
// gh refuses to print a log with terminal colours unless asked; one too old to refuse doesn't know the flag.
const RAW_LOG = "--allow-escape-sequences";
const UNKNOWN_RAW_LOG = `unknown flag: ${RAW_LOG}`;

export function ghClient(cwd: string, runner: Runner, budget = GH_CALL_BUDGET): GhClient {
  let callsLeft = budget;
  const cache = new Map<string, Result<unknown>>();

  function call<T>(argv: string[], parse: (stdout: string) => T | undefined, cached = false): Result<T> {
    const key = argv.join(" ");
    if (cached && cache.has(key)) return cache.get(key) as Result<T>;
    if (callsLeft <= 0) return { ok: false, reason: `gh call budget (${budget}) spent` };
    callsLeft -= 1;
    const result = runner.run(["gh", ...argv], { cwd });
    const value = result.code === 0 ? parse(result.stdout) : undefined;
    const outcome: Result<T> =
      value === undefined ? { ok: false, reason: firstLine(result.stderr) || `gh ${argv[0]} ${argv[1]} gave no usable output` } : { ok: true, value };
    if (cached) cache.set(key, outcome);
    return outcome;
  }

  const json = <T>(convert: (value: unknown) => T | undefined) => (stdout: string) => convert(parseJson(stdout));
  const jobLog = (jobId: number, ...flags: string[]) => call(["api", `repos/{owner}/{repo}/actions/jobs/${jobId}/logs`, ...flags], (stdout) => stdout || undefined);
  return {
    prView: (target) => call(["pr", "view", ...(target === undefined ? [] : [String(target)]), "--json", PR_FIELDS], json(toPrView)),
    runWorkflowId: (runId) => call(["run", "view", String(runId), "--json", "workflowDatabaseId"], json(toWorkflowId), true),
    runJobs: (runId) => call(["run", "view", String(runId), "--json", "jobs"], json(toJobs), true),
    run: (runId) => call(["run", "view", String(runId), "--json", RUN_DETAIL_FIELDS], json((value) => toRunDetail(runId, value)), true),
    jobLog: (jobId) => {
      const log = jobLog(jobId, RAW_LOG);
      return !log.ok && log.reason === UNKNOWN_RAW_LOG ? jobLog(jobId) : log;
    },
    branchRuns: (branch, workflowId, limit) =>
      call(["run", "list", "--branch", branch, "--workflow", String(workflowId), "--limit", String(limit), "--json", RUN_FIELDS], json(toWorkflowRuns), true),
    commitRuns: (sha) => call(["run", "list", "--commit", sha, "--limit", COMMIT_RUN_LIMIT, "--json", COMMIT_RUN_FIELDS], json(toCommitRuns)),
  };
}


// gh says "no pull requests found" only when it asked GitHub and the branch has none; anything else is a failure.
const NO_PULL_REQUESTS = /^no pull requests found/;

export type PrLookup = { kind: "found"; view: PrView } | { kind: "none" } | { kind: "failed"; reason: string };

export function prLookup(gh: GhClient, branch: string): PrLookup {
  const view = gh.prView(branch);
  if (view.ok) return { kind: "found", view: view.value };
  return NO_PULL_REQUESTS.test(view.reason) ? { kind: "none" } : { kind: "failed", reason: view.reason };
}
