import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { AsyncRunner } from "../core/run";
import { isCalendarDay } from "../core/schedule";
import type { PhaseMerge } from "../plan/docs/delivery-doc";
import type { WorkflowRun } from "../plan/live-rules";
import { GH_TIMEOUT_MS } from "./gh-lists";

type Merge = Pick<PhaseMerge, "number" | "head" | "mergedSha">;
type Run = WorkflowRun & { sha: string; branch: string };

export function releaseGitHub(cwd: string, project: string, branch: string, runner: AsyncRunner) {
  const [, host, repo] = /^([\w.-]+)\/([\w.-]+\/[\w.-]+)$/.exec(project) ?? [];
  async function api(path: string, pages = false): Promise<unknown> {
    if (!host || !repo) return;
    const args = ["gh", "api", "--hostname", host, `repos/${repo}/${path}`];
    if (pages) args.push("--paginate", "--slurp");
    const result = await runner.run(args, { cwd, timeoutMs: GH_TIMEOUT_MS, boundOutput: true });
    return result.code === 0 ? parseJson(result.stdout) : undefined;
  }
  return {
    async mergeDetails({ number, head, mergedSha }: Merge, paths = false) {
      const pr = await api(`pulls/${number}`);
      if (!isRecord(pr) || pr.number !== number || pr.merged !== true || pr.merge_commit_sha !== mergedSha
        || !isRecord(pr.base) || pr.base.ref !== branch || !isRecord(pr.head) || pr.head.sha !== head) return;
      const time = githubInstant(pr.merged_at);
      if (!time) return;
      if (!paths) return { time };
      const files = changedFiles(await api(`pulls/${number}/files?per_page=100`, true), pr.changed_files);
      if (files) return { time, files };
    },
    async runs(sha: string) {
      const runs = readPages(await api(`actions/runs?head_sha=${sha}&per_page=100`, true));
      return runs?.every(run => run.sha === sha) ? runs : undefined;
    },
    async successes(workflow: number, since: number) {
      const query = `branch=${encodeURIComponent(branch)}&status=success&created=%3E%3D${new Date(since).toISOString()}`;
      const runs = readPages(await api(`actions/workflows/${workflow}/runs?${query}&per_page=100`, true));
      return runs?.filter(run => run.branch === branch && run.workflow === workflow && run.result === "success");
    },
  };
}

export function githubInstant(value: unknown): string | undefined {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT[0-2]\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)
    && isCalendarDay(value.slice(0, 10)) && Number.isFinite(Date.parse(value)) && Number(value.slice(11, 13)) < 24 ? value : undefined;
}

function readPages(value: unknown): Run[] | undefined {
  if (!Array.isArray(value) || !isRecord(value[0])) return;
  const total = value[0].total_count;
  const runs: Run[] = [];
  for (const page of value) {
    if (!isRecord(page) || page.total_count !== total || !Array.isArray(page.workflow_runs)) return;
    for (const row of page.workflow_runs) {
      const run = readRun(row);
      if (!run) return;
      runs.push(run);
    }
  }
  if (runs.length === total && new Set(runs.map(run => run.id)).size === total) return runs;
}

function readRun(row: unknown): Run | undefined {
  if (!isRecord(row)) return;
  const { id, workflow_id: workflow, head_sha: sha, head_branch: branch, name, status, conclusion } = row;
  const start = githubInstant(row.run_started_at);
  if (!start || typeof sha !== "string" || !fullCommit(sha) || typeof name !== "string" || !name.trim()
    || typeof branch !== "string" || !branch || typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0
    || typeof workflow !== "number" || !Number.isSafeInteger(workflow) || workflow <= 0) return;
  const run = { id, workflow, name, sha, branch, started: Date.parse(start) };
  if (status === "completed" && typeof conclusion === "string" && conclusion.trim()) {
    const result = conclusion === "failure" || conclusion === "success" || conclusion === "cancelled" ? conclusion : "other";
    return { ...run, result };
  }
  if (typeof status === "string" && ["requested", "waiting", "queued", "pending", "in_progress"].includes(status) && conclusion === null)
    return { ...run, result: "pending" };
}

function changedFiles(pages: unknown, total: unknown): string[] | undefined {
  if (!Array.isArray(pages) || !pages.every(Array.isArray)) return;
  const rows = pages.flat();
  if (!rows.length || rows.length !== total) return;
  const paths = new Set<string>(), previous = new Set<string>();
  const valid = (path: unknown): path is string => typeof path === "string" && !!path && !path.includes("\ufffd");
  for (const row of rows) {
    if (!isRecord(row) || !valid(row.filename) || paths.has(row.filename)
      || !["added", "removed", "modified", "renamed", "copied", "changed", "unchanged"].includes(row.status as string)) return;
    paths.add(row.filename);
    if (row.status === "renamed" || row.previous_filename !== undefined) {
      if (!valid(row.previous_filename)) return;
      previous.add(row.previous_filename);
    }
  }
  return [...paths, ...previous];
}
