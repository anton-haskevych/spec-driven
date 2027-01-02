import { processGone, processHolder } from "../core/pid-file";
import { bookkeeping, change } from "../hub/change";
import { isHeld, LEASE_LOST } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import type { PhaseMerge } from "../plan/docs/delivery-doc";
import { releaseDecision, type WorkflowRun } from "../plan/live-rules";
import type { releaseGitHub } from "../pr/release-github";

export interface Observer {
  hub: Hub;
  project: string;
  at: number;
  now(): number;
  github: ReturnType<typeof releaseGitHub>;
  contains(merge: string, descendant: string): boolean;
}

export interface Check {
  sha: string;
  number: number;
  head: string;
  checked: number;
  merged: string | null;
  files: string[] | null;
  settled: boolean;
  runs: string;
  reason: string;
}

interface Stored extends Omit<Check, "settled" | "files"> { settled: number; files: string | null }

interface Policy {
  paths: boolean;
  hold(sha: string, files: string[] | null): string | undefined;
}

export function releaseChecks(hub: Hub, project: string) {
  return read(hub, db => {
    const rows = db.query<Stored, [string]>("SELECT * FROM release_checks WHERE project = ?").all(project);
    return new Map(rows.map(row => [row.sha, { ...row, files: row.files ? JSON.parse(row.files) as string[] : null, settled: row.settled === 1 }]));
  });
}

// Whether GitHub still has something to say about this merge. What a person releases, and what Git has to say first, isn't asked.
export function asksGitHub({ mergedSha, number, head }: PhaseMerge, checks: ReadonlyMap<string, Check>, policy?: Policy): boolean {
  const check = checks.get(mergedSha);
  if (!check?.merged || check.number !== number || check.head !== head || (policy?.paths && !check.files)) return true;
  return !check.settled && !policy?.hold(mergedSha, check.files);
}

const MAX_COMMITS = 10;
const PARALLEL = 3;
const LEASE_MS = 120_000;

export async function observeReleases(ports: Observer, merges: readonly PhaseMerge[], policy?: Policy) {
  const { hub, project, now, at } = ports;
  const taken = bookkeeping.takeLease(hub, `releases ${project}`, processHolder(process.pid), now(), LEASE_MS, processGone);
  if (!taken.ok || !taken.value) return;
  const lease = taken.value;
  try {
    const stored = releaseChecks(hub, project);
    if (!stored.ok) return;
    const checks: Map<string, Check> = stored.value;
    if ([...checks.values()].some(check => check.checked >= at)) return;
    const queue = new Map(merges.map(merge => [merge.mergedSha, merge]));
    for (const { mergedSha, number, head } of queue.values()) {
      const old = checks.get(mergedSha);
      if (old && (old.number !== number || old.head !== head)) checks.delete(mergedSha);
    }
    const due = [...queue.values()].filter(merge => asksGitHub(merge, checks, policy));
    const age = (merge: PhaseMerge) => checks.get(merge.mergedSha)?.checked ?? 0;
    const batch = due.sort((a, b) => age(a) - age(b)).slice(0, MAX_COMMITS);
    for (let i = 0; i < batch.length; i += PARALLEL) {
      const renewed = bookkeeping.renewLease(hub, lease, now(), LEASE_MS);
      if (!renewed.ok || !renewed.value) return;
      const rows = await Promise.all(batch.slice(i, i + PARALLEL).map(merge =>
        observe(ports, merge, checks.get(merge.mergedSha), policy)));
      for (const row of rows) checks.set(row.sha, row);
    }
    const saved = change(hub, db => {
      if (!isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
      for (const { mergedSha } of queue.values()) {
        const row = checks.get(mergedSha);
        if (!row) continue;
        const reason = policy?.hold(mergedSha, row.files) ?? (row.settled ? "" : row.reason);
        db.run(`INSERT OR REPLACE INTO release_checks (project, sha, number, head, checked, merged, settled, runs, reason, files)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [project, row.sha, row.number, row.head, row.checked, row.merged, +row.settled, row.runs, reason, row.files && JSON.stringify(row.files)]);
      }
      return { ok: true, value: checks, events: "bookkeeping" };
    });
    return saved.ok ? saved.value : undefined;
  } finally {
    bookkeeping.giveBackLease(hub, lease);
  }
}

async function observe(ports: Observer, merge: PhaseMerge, before?: Check, policy?: Policy): Promise<Check> {
  const { number, head, mergedSha: sha } = merge;
  const row = { number, head, sha, checked: ports.at, merged: before?.merged ?? null, files: before?.files ?? null, runs: before?.runs ?? "", settled: false };
  const reason = before?.reason || "release evidence unavailable";
  try {
    if (!row.merged || (policy?.paths && !row.files)) {
      const details = await ports.github.mergeDetails(merge, policy?.paths);
      if (!details) return { ...row, reason };
      row.merged = details.time;
      row.files = details.files ?? null;
    }
    const held = policy?.hold(sha, row.files);
    if (held || before?.settled) return { ...row, settled: !!before?.settled, reason: held ?? "" };
    const runs = await ports.github.runs(sha);
    if (!runs) return { ...row, reason };
    const ids = new Set(runs.map(run => String(run.id)));
    if (row.runs && row.runs.split(",").some(id => !ids.has(id))) return { ...row, reason };
    row.runs = [...ids].join(",");
    const later = await recoveries(ports, sha, runs);
    const decision = releaseDecision(runs, Date.parse(row.merged), ports.at, later);
    if (decision.kind === "failed") return { ...row, reason: `release failed: ${decision.workflows.join(", ")}` };
    return { ...row, settled: decision.kind === "live", reason: decision.kind === "live" ? "" : "release pending" };
  } catch {
    return { ...row, reason };
  }
}

async function recoveries({ github, contains }: Observer, sha: string, runs: WorkflowRun[]) {
  const later: WorkflowRun[] = [];
  const failures = runs.filter(run => run.result === "failure" || run.result === "cancelled");
  for (const workflow of new Set(failures.map(run => run.workflow))) {
    const since = Math.min(...failures.filter(run => run.workflow === workflow).map(run => run.started));
    const successes = await github.successes(workflow, since);
    for (const run of successes ?? []) {
      if (contains(sha, run.sha)) later.push({ ...run, containsMergeOnDefault: true });
    }
  }
  return later;
}
