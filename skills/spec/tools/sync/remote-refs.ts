import type { Result } from "../core/result";
import { change } from "../hub/change";
import { isHeld, LEASE_LOST, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";

// Every branch and every copy of unsaved work that origin has, by ref. A commit named here may be missing in a clone.

export interface RemoteRefs {
  // When the round began that listed them. 0: none did, so what is missing here may be there.
  readAt: number;
  tips: ReadonlyMap<string, string>;
}

export function storeRemoteRefs(hub: Hub, project: string, tips: RemoteRefs["tips"], at: number, lease: Lease): Result<void> {
  return change(hub, (db) => {
    if (!isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
    const known = new Map(db.query<{ ref: string; tip: string }, [string]>("SELECT ref, tip FROM remote_refs WHERE project = ?").all(project).map(({ ref, tip }) => [ref, tip]));
    for (const [ref, tip] of tips) if (known.get(ref) !== tip) db.run("INSERT OR REPLACE INTO remote_refs (project, ref, tip) VALUES (?, ?, ?)", [project, ref, tip]);
    for (const ref of known.keys()) if (!tips.has(ref)) db.run("DELETE FROM remote_refs WHERE project = ? AND ref = ?", [project, ref]);
    db.run("INSERT INTO synced (project, left_at) VALUES (?1, ?2) ON CONFLICT (project) DO UPDATE SET left_at = ?2", [project, at]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

export const remoteRefs = (hub: Hub, project: string): Result<RemoteRefs> => read(hub, (db) => ({
  readAt: db.query<{ at: number | null }, [string]>("SELECT left_at AS at FROM synced WHERE project = ?").get(project)?.at ?? 0,
  tips: new Map(db.query<{ ref: string; tip: string }, [string]>("SELECT ref, tip FROM remote_refs WHERE project = ?").all(project).map(({ ref, tip }) => [ref, tip])),
}));
