import { booleanField, isRecord, numberField, stringField, type FrontmatterData } from "../core/frontmatter";
import { rollupToChecks } from "./checks/rollup";
import type { CommitRun, Job, PrView, RunDetail, WorkflowRun } from "./checks/types";

export function toPrView(value: unknown): PrView | undefined {
  if (!isRecord(value)) return undefined;
  const number = numberField(value, "number");
  const state = stringField(value, "state");
  if (number === undefined || state === undefined) return undefined;
  const mergedAt = state === "MERGED" ? stringField(value, "mergedAt") : undefined;
  const closedAt = state === "OPEN" ? undefined : stringField(value, "closedAt");
  return {
    number,
    state,
    isDraft: booleanField(value, "isDraft") ?? false,
    mergeable: stringField(value, "mergeable") ?? "UNKNOWN",
    mergeStateStatus: stringField(value, "mergeStateStatus") ?? "UNKNOWN",
    headRefOid: stringField(value, "headRefOid") ?? "",
    headRefName: stringField(value, "headRefName") ?? "",
    baseRefName: stringField(value, "baseRefName") ?? "",
    ...(value.isCrossRepository === true ? { fork: true } : {}),
    url: stringField(value, "url") ?? "",
    checks: rollupToChecks(value.statusCheckRollup),
    ...mergeCommit(value.mergeCommit),
    ...(closedAt ? { closedAt } : {}),
    ...(mergedAt ? { mergedAt } : {}),
  };
}

function mergeCommit(value: unknown): Pick<PrView, "mergeCommit"> {
  const oid = isRecord(value) ? stringField(value, "oid") : undefined;
  return oid ? { mergeCommit: oid } : {};
}

export function toJobs(value: unknown): Job[] | undefined {
  const jobs = isRecord(value) ? value.jobs : undefined;
  if (!Array.isArray(jobs)) return undefined;
  return jobs.filter(isRecord).flatMap((job) => {
    const id = numberField(job, "databaseId");
    const name = stringField(job, "name");
    return id === undefined || name === undefined ? [] : [{ id, name, conclusion: stringField(job, "conclusion") ?? "" }];
  });
}

export function toRunDetail(id: number, value: unknown): RunDetail | undefined {
  const jobs = toJobs(value);
  if (!isRecord(value) || !jobs) return undefined;
  const status = stringField(value, "status");
  const attempt = numberField(value, "attempt");
  if (status === undefined || attempt === undefined) return undefined;
  return { id, status, conclusion: stringField(value, "conclusion") ?? "", attempt, jobs };
}

export function toWorkflowId(value: unknown): number | undefined {
  return isRecord(value) ? numberField(value, "workflowDatabaseId") : undefined;
}

export function toWorkflowRuns(value: unknown): WorkflowRun[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(isRecord).flatMap((run: FrontmatterData) => {
    const id = numberField(run, "databaseId");
    if (id === undefined) return [];
    return [{ id, conclusion: stringField(run, "conclusion") ?? "", createdAt: stringField(run, "createdAt") ?? "" }];
  });
}

export function toCommitRuns(value: unknown): CommitRun[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(isRecord).flatMap((run: FrontmatterData) => {
    const id = numberField(run, "databaseId");
    if (id === undefined) return [];
    return [{ id, status: stringField(run, "status") ?? "", conclusion: stringField(run, "conclusion") ?? "" }];
  });
}
