import type { Database } from "bun:sqlite";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { fromStored } from "./change-kinds";

// Changes that the board has no place for any more, though what they say may be the only copy. They stay here whole until
// somebody who read one has made another change in its place.

export interface DisplacedChange {
  id: number;
  marker: string | null;
  command: string;
  // Both exactly as they were saved. Nobody is sure that they can be read.
  args: string;
  author: string;
  madeAt: number;
  reason: string;
  shownTo: readonly string[];
}

export function displace(db: Database, id: number, reason: string, now: number): void {
  db.run(`INSERT INTO displaced_changes (project, common_dir, kind, args, actor, made_at, marker, reason, displaced_at, shown_to)
    SELECT project, common_dir, kind, args, actor, made_at, marker, ?, ?, '[]' FROM unsent WHERE id = ?`, [reason, now, id]);
}

export function displacedChanges(hub: Hub, project: string): Result<DisplacedChange[]> {
  return read(hub, (db) => displacedIn(db, project));
}

export function displacedIn(db: Database, project: string): DisplacedChange[] {
  return db.query<Omit<DisplacedChange, "shownTo"> & { shownTo: string }, [string]>(`SELECT id, marker, kind AS command, args, actor AS author, made_at AS madeAt, reason, shown_to AS shownTo
    FROM displaced_changes WHERE project = ? ORDER BY id`).all(project).map((row) => ({ ...row, ...asMade(row), shownTo: sessionsIn(row.shownTo) }));
}

// The text stays as it was saved unless the change was stored behind another one.
function asMade({ command, args }: Pick<DisplacedChange, "command" | "args">) {
  const stored = { command, args: parseJson(args) }, made = fromStored(stored);
  return made === stored ? {} : { command: made.command, args: JSON.stringify(made.args) };
}

const sessionsIn = (text: string): string[] => {
  const sessions = parseJson(text);
  return Array.isArray(sessions) ? sessions.filter((each) => typeof each === "string") : [];
};

export function markShown(hub: Hub, ids: readonly number[], session: string): Result<void> {
  return change(hub, (db) => {
    for (const id of ids) db.run(`UPDATE displaced_changes SET shown_to = json_insert(shown_to, '$[#]', ?2)
      WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM json_each(shown_to) WHERE value = ?2)`, [id, session]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

// `by`: the change that takes their place. They go when it is on the board, and stay when it is displaced itself.
export function takePlaceOf(db: Database, ids: readonly number[], by: string): void {
  for (const id of ids) db.run("UPDATE displaced_changes SET settled_by = ? WHERE id = ?", [by, id]);
}

export function settledBy(db: Database, project: string, marker: string): void {
  db.run("DELETE FROM displaced_changes WHERE project = ? AND settled_by = ?", [project, marker]);
}

export function settle(hub: Hub, ids: readonly number[]): Result<void> {
  return change(hub, (db) => {
    for (const id of ids) db.run("DELETE FROM displaced_changes WHERE id = ?", [id]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}
