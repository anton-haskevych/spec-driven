import type { Database } from "bun:sqlite";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { isHeld, LEASE_LOST, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { HOLD_LABEL, type PrReview, type PrRow } from "./checks/rollup";
import type { PrReading } from "./observe";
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

export type PullRead = { seenAt: number; pull: SeenPull } | "unread";

export function seenPulls(hub: Hub, project: string): Result<Map<number, PullRead>> {
  return read(hub, (db) => new Map(rowsOf(db, project).map((row) => [row.number, readOf(row)])));
}

function rowsOf(db: Database, project: string): Row[] {
  return db.query<Row, [string]>("SELECT number, branch, head, state, draft, review, review_ids, held, seen_at FROM pulls WHERE project = ?").all(project);
}

function readOf({ number, branch, head, state, draft, review, review_ids, held, seen_at }: Row): PullRead {
  if (!state || !branch) return "unread";
  return { seenAt: seen_at ?? 0, pull: { number, branch, ...(head && { headRefOid: head }), state, draft: !!draft, ...(review && { review }),
    reviewIds: review_ids ? review_ids.split("\n") : [], held: !!held } };
}

export function storePulls(hub: Hub, project: string, readings: readonly PrReading[], lease: Lease): Result<void> {
  return change(hub, (db) => {
    if (!isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
    const known = new Map(rowsOf(db, project).map((row) => [row.number, readOf(row)]));
    const events: NewEvent[] = [];
    for (const reading of readings) {
      const now = seenPull(reading);
      const before = known.get(now.number);
      const text = pullNews(before && before !== "unread" ? before.pull : undefined, now);
      if (!text) continue;
      put(db, project, now);
      events.push({ project, kind: "pr-changed", text });
    }
    return { ok: true, value: undefined, events };
  });
}

export function seenPull({ number, branch, headRefOid, state, draft, review, reviewIds = [], labels = [] }: Omit<PrRow, "checks">): SeenPull {
  return { number, branch, ...(headRefOid && { headRefOid }), state, draft, ...(review && { review }), reviewIds, held: labels.includes(HOLD_LABEL) };
}

// `seen_at` moves once everything is stored (bookkeeping.markRead).
function put(db: Database, project: string, { number, branch, headRefOid, state, draft, review, reviewIds, held }: SeenPull): void {
  db.run(`INSERT INTO pulls (project, number, branch, head, state, draft, review, review_ids, held) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (project, number) DO UPDATE SET branch = excluded.branch, head = excluded.head, state = excluded.state, draft = excluded.draft,
      review = excluded.review, review_ids = excluded.review_ids, held = excluded.held`,
  [project, number, branch, headRefOid ?? null, state, draft ? 1 : 0, review ?? null, reviewIds.join("\n"), held ? 1 : 0]);
}
