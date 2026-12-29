import type { Result } from "../core/result";
import type { PushedBranch } from "../crew/rules/cloud-times";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { isHeld, LEASE_LOST, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";

// The newest commit of each cloud worker's branch, and when it was first seen. Only its id: the commit itself is not in this
// clone, so nobody may hand it to Git before it was fetched (core/bring-commit.ts).

export interface CloudTip { branch: string; tip: string | undefined }

// `at`: when the round began that read them.
export function storeCloudTips(hub: Hub, project: string, tips: readonly CloudTip[], at: number, lease: Lease): Result<void> {
  return change(hub, (db) => {
    if (!isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
    const events = tips.flatMap(({ branch, tip }): NewEvent[] => {
      db.run(`INSERT INTO cloud_observations (project, branch, tip, read_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (project, branch) DO UPDATE SET tip = excluded.tip, read_at = excluded.read_at`, [project, branch, tip ?? null, at]);
      if (!tip) return [];
      const { changes } = db.run(`INSERT INTO cloud_tips (project, branch, tip, seen_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (project, branch) DO UPDATE SET tip = excluded.tip, seen_at = excluded.seen_at WHERE tip <> excluded.tip`, [project, branch, tip, at]);
      return changes ? [{ project, kind: "branch-moved", text: `New commits on ${branch}` }] : [];
    });
    return { ok: true, value: undefined, events: events.length ? events : "bookkeeping" };
  });
}

// When each branch last had something new, for whoever shows them all.
export const cloudPushes = (hub: Hub, project: string): Result<ReadonlyMap<string, number>> => read(hub, (db) =>
  new Map(db.query<{ branch: string; since: number }, [string]>("SELECT branch, seen_at AS since FROM cloud_tips WHERE project = ?").all(project).map(({ branch, since }) => [branch, since])));

export function pushedBranch(hub: Hub, project: string, branch: string): Result<PushedBranch> {
  return read(hub, (db) => {
    const seen = db.query<{ tip: string; since: number }, [string, string]>("SELECT tip, seen_at AS since FROM cloud_tips WHERE project = ? AND branch = ?").get(project, branch);
    const last = db.query<{ tip: string | null; readAt: number }, [string, string]>(
      "SELECT tip, read_at AS readAt FROM cloud_observations WHERE project = ? AND branch = ?").get(project, branch);
    if (!last || (seen && seen.since > last.readAt)) return { ...seen, readAt: seen?.since ?? 0 };
    if (last.tip === null) return { readAt: last.readAt };
    return last.tip === seen?.tip ? { ...seen, readAt: last.readAt } : { readAt: 0 };
  });
}

export function observedBranches(hub: Hub, project: string, branch?: string): Result<Map<string, string | null>> {
  return read(hub, db => {
    const rows = db.query<{ branch: string; tip: string | null }, [string, string | null]>(`SELECT branch, tip FROM cloud_observations
      WHERE project = ?1 AND (?2 IS NULL OR branch = ?2) AND read_at = (SELECT MAX(read_at) FROM cloud_observations WHERE project = ?1)
      AND read_at >= COALESCE((SELECT tried_at FROM synced WHERE project = ?1), 0)`).all(project, branch ?? null);
    return new Map(rows.map(({ branch, tip }) => [branch, tip]));
  });
}
