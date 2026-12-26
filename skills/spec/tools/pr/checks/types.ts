export const BUCKETS = ["pass", "fail", "queued", "running", "skipping", "cancel"] as const;
export type Bucket = (typeof BUCKETS)[number];

export interface Check {
  name: string;
  bucket: Bucket;
  workflow: string;
  link: string;
  startedAt?: string;
  completedAt?: string;
  runId?: number;
  jobId?: number;
}

export interface PrView {
  number: number;
  state: string;
  isDraft: boolean;
  mergeable: string;
  mergeStateStatus: string;
  headRefOid: string;
  headRefName: string;
  baseRefName: string;
  fork?: true;
  url: string;
  mergeCommit?: string;
  closedAt?: string;
  mergedAt?: string;
  checks: Check[];
}

export interface Job {
  name: string;
  id: number;
  conclusion: string;
}

// One attempt of a workflow run: `status` is "completed" once every job finished; `attempt` counts re-runs from 1.
export interface RunDetail {
  id: number;
  status: string;
  conclusion: string;
  attempt: number;
  jobs: Job[];
}

export interface WorkflowRun {
  id: number;
  conclusion: string;
  createdAt: string;
}

export interface CommitRun {
  id: number;
  status: string;
  conclusion: string;
}
