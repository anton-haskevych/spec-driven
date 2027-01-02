import type { Database } from "bun:sqlite";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { isHeld, LEASE_LOST, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { HOLD_LABEL, type PrReview, type PrRow } from "./checks/rollup";
import type { PrLists } from "./gh-lists";
import { githubInstant } from "./github-instant";
import { pullAnswer, type PullAnswer } from "./pull-answers";
import { pullNews, type SeenPull } from "./pull-event-rules";

interface Row {
  number: number;
  branch: string | null;
  head: string | null;
  state: PrRow["state"] | null;
  draft: number | null;
  review: PrReview | null;
  review_ids: string | null;
  held: number | null;
  seen_at: number | null;
}

// What decides whether a branch takes commits (publish/branch-rules.ts).
export type BranchPull = Pick<PrRow, "number" | "state" | "draft" | "base" | "fork" | "mergeCommit" | "headRefOid">;

export type PullRead = { seenAt: number; pull: SeenPull } | "unread";

export function seenPulls(hub: Hub, project: string): Result<Map<number, PullRead>> {
  return read(hub, (db) => new Map(rowsOf(db, project).map((row) => [row.number, readOf(row)])));
}

// The PRs of a branch name. The table has no column for base, fork and merge, and a PR stored without an answer has none of
// them. Its head comes from the same answer: a head of another moment would lose files. One that nobody has read yet says nothing.
export function pullsOfBranch(hub: Hub, project: string, branch: string): Result<BranchPull[]> {
  return read(hub, (db) => db.query<Pick<PrRow, "number" | "state"> & { draft: number | null; answer: string | null }, [string, string]>("SELECT number, state, draft, answer FROM pulls WHERE project = ? AND branch = ? AND state IS NOT NULL").all(project, branch)
    .map(({ number, state, draft, answer }) => {
      const json = answer === null ? undefined : parseJson(answer), { base, fork, mergeCommit, headRefOid } = (isRecord(json) && pullAnswer(json)?.row) || {};
      return { number, state, draft: !!draft, base, fork, mergeCommit, headRefOid };
    }));
}

// When each PR was merged, by its number. Only the answer has the time.
export function mergeTimes(hub: Hub, project: string): ReadonlyMap<number, string> {
  const times = read(hub, (db) => db.query<{ number: number; at: unknown }, [string]>("SELECT number, json_extract(answer, '$.mergedAt') AS at FROM pulls WHERE project = ? AND state = 'MERGED' AND json_valid(answer)").all(project));
  return new Map(times.ok ? times.value.flatMap(({ number, at }) => { const time = githubInstant(at); return time ? [[number, time] as const] : []; }) : []);
}

// The two lists as GitHub gave them. Only the first says anything about CI.
export const storedLists = (hub: Hub, project: string): Result<PrLists> => read(hub, (db) => listsIn(db, project));

export function listsIn(db: Database, project: string): PrLists {
  const answers = db.query<{ answer: string }, [string]>("SELECT answer FROM pulls WHERE project = ? AND answer IS NOT NULL ORDER BY number DESC").all(project).map(({ answer }) => parseJson(answer));
  const isOpen = (answer: unknown) => isRecord(answer) && "statusCheckRollup" in answer;
  return { open: answers.filter(isOpen), recent: answers.filter((answer) => !isOpen(answer)) };
}

function rowsOf(db: Database, project: string): Row[] {
  return db.query<Row, [string]>("SELECT number, branch, head, state, draft, review, review_ids, held, seen_at FROM pulls WHERE project = ?").all(project);
}

function readOf({ number, branch, head, state, draft, review, review_ids, held, seen_at }: Row): PullRead {
  if (!state || !branch) return "unread";
  return { seenAt: seen_at ?? 0, pull: { number, branch, ...(head && { headRefOid: head }), state, draft: !!draft, ...(review && { review }),
    reviewIds: review_ids ? review_ids.split("\n") : [], held: !!held } };
}

// What GitHub answered at `at`. CI is saved with it and is nobody's news. The first answer of a project is a snapshot, and
// a PR that was already over when it was first seen is no news either, unless somebody waits for it.
export function storePulls(hub: Hub, project: string, answers: readonly PullAnswer[], at: number, lease: Lease): Result<void> {
  return change(hub, (db) => {
    if (!isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
    const known = new Map(rowsOf(db, project).map((row) => [row.number, readOf(row)]));
    const first = !db.query<{ at: number | null }, [string]>("SELECT prs_at AS at FROM synced WHERE project = ?").get(project)?.at;
    const events: NewEvent[] = [];
    for (const { row, json } of answers) {
      const now = seenPull(row);
      const before = known.get(now.number);
      put(db, project, now, at, JSON.stringify(json));
      if (before === undefined && (first || now.state !== "OPEN")) continue;
      const text = pullNews(before && before !== "unread" ? before.pull : undefined, now);
      if (text) events.push({ project, kind: "pr-changed", text });
    }
    db.run("INSERT INTO synced (project, prs_at) VALUES (?1, ?2) ON CONFLICT (project) DO UPDATE SET prs_at = max(coalesce(prs_at, 0), ?2)", [project, at]);
    return { ok: true, value: undefined, events: events.length ? events : "bookkeeping" };
  });
}

export function seenPull({ number, branch, headRefOid, state, draft, review, reviewIds = [], labels = [] }: Omit<PrRow, "checks">): SeenPull {
  return { number, branch, ...(headRefOid && { headRefOid }), state, draft, ...(review && { review }), reviewIds, held: labels.includes(HOLD_LABEL) };
}

function put(db: Database, project: string, { number, branch, headRefOid, state, draft, review, reviewIds, held }: SeenPull, at: number, answer: string): void {
  db.run(`INSERT INTO pulls (project, number, branch, head, state, draft, review, review_ids, held, seen_at, answer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (project, number) DO UPDATE SET branch = excluded.branch, head = excluded.head, state = excluded.state, draft = excluded.draft,
      review = excluded.review, review_ids = excluded.review_ids, held = excluded.held, seen_at = excluded.seen_at, answer = excluded.answer`,
  [project, number, branch, headRefOid ?? null, state, draft ? 1 : 0, review ?? null, reviewIds.join("\n"), held ? 1 : 0, at, answer]);
}
