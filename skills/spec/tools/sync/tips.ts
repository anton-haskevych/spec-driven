import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { isHeld, LEASE_LOST, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import type { NewestCommit, RemoteState } from "./fetch";

export function storedMain(hub: Hub, project: string): Result<{ name: string; tip: string } | undefined> {
  return read(hub, (db) => {
    const row = db.query<{ name: string | null; tip: string | null }, [string]>("SELECT main_name AS name, main_tip AS tip FROM synced WHERE project = ?").get(project);
    return row?.name && row.tip ? { name: row.name, tip: row.tip } : undefined;
  });
}

export function storedMainTip(hub: Hub, project: string): string | undefined {
  const main = storedMain(hub, project);
  return main.ok ? main.value?.tip : undefined;
}

// Every tip the hub has, by branch name.
export function storedTips(hub: Hub, project: string): Result<Map<string, string>> {
  const main = storedMain(hub, project);
  if (!main.ok) return main;
  return read(hub, (db) => new Map([
    ...db.query<{ name: string; tip: string }, [string]>("SELECT name, tip FROM branches WHERE project = ?").all(project).map(({ name, tip }): [string, string] => [name, tip]),
    ...(main.value ? [[main.value.name, main.value.tip] as const] : []),
  ]));
}

// Main and the branches people work on, as far as they moved. Only rounds write these, one at a time, so a tip never goes back.
// One that is gone keeps its tip: the commits were there, and that explains them.
export function storeTips(hub: Hub, project: string, { main, branches, has = new Map() }: Pick<RemoteState, "main" | "branches" | "has">, at: number, lease: Lease): Result<void> {
  return change(hub, (db) => {
    if (!isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
    const events: NewEvent[] = [];
    if (main) {
      const stored = db.query<{ name: string | null; tip: string | null }, [string]>("SELECT main_name AS name, main_tip AS tip FROM synced WHERE project = ?").get(project);
      if (stored?.tip !== main.tip || stored.name !== main.name) {
        db.run(`INSERT INTO synced (project, main_name, main_tip) VALUES (?, ?, ?)
          ON CONFLICT (project) DO UPDATE SET main_name = excluded.main_name, main_tip = excluded.main_tip`, [project, main.name, main.tip]);
        if (stored?.tip !== main.tip) events.push(tipEvent(project, "main-moved", main));
      }
    }
    for (const branch of branches) {
      const { changes } = db.run(`INSERT INTO branches (project, name, tip) VALUES (?, ?, ?)
        ON CONFLICT (project, name) DO UPDATE SET tip = excluded.tip WHERE tip <> excluded.tip`, [project, branch.name, branch.tip]);
      if (changes > 0) events.push(tipEvent(project, "branch-moved", branch));
    }
    for (const [name, isThere] of has) db.run("UPDATE branches SET gone = ?3 WHERE project = ?1 AND name = ?2 AND (gone IS NULL) = (?3 IS NOT NULL)", [project, name, isThere ? null : at]);
    return { ok: true, value: undefined, events: events.length ? events : "bookkeeping" };
  });
}

function tipEvent(project: string, kind: "main-moved" | "branch-moved", { name, person, subject }: NewestCommit): NewEvent {
  return { project, kind, ...(person && { person }), text: `Newest on ${name}: ${subject}` };
}
