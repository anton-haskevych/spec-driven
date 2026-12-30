import type { Result } from "../core/result";
import { read, type Hub } from "../hub/open";

// How far a project was read, as its last rounds noted it.

export interface Freshness {
  // When the last round began and what went wrong, since when.
  tried?: number;
  problem?: { text: string; since: number };
  // When each part was read. 0: never.
  record: number;
  claims: number;
  pulls: number;
  // Branches and copies of unsaved work.
  left: number;
  // Why GitHub didn't answer when it was last asked.
  pullsProblem?: string;
  releaseProblem?: string;
}

interface Row {
  tried: number | null;
  problem: string | null;
  since: number | null;
  record: number | null;
  claims: number | null;
  pulls: number | null;
  left: number | null;
  pullsProblem: string | null;
  releaseProblem: string | null;
}

export function freshnessOf(hub: Hub, project: string): Result<Freshness> {
  const found = read(hub, (db) => db.query<Row, [string]>(`SELECT tried_at AS tried, problem, problem_since AS since, record_at AS record,
    claims_at AS claims, prs_at AS pulls, left_at AS left, prs_problem AS pullsProblem, release_problem AS releaseProblem FROM synced WHERE project = ?`).get(project));
  if (!found.ok) return found;
  const { tried, problem, since, record, claims, pulls, left, pullsProblem, releaseProblem } = found.value ?? {};
  return { ok: true, value: { ...(tried && { tried }), ...(problem && { problem: { text: problem, since: since ?? 0 } }), record: record ?? 0, claims: claims ?? 0, pulls: pulls ?? 0, left: left ?? 0, ...(pullsProblem && { pullsProblem }), ...(releaseProblem && { releaseProblem }) } };
}
