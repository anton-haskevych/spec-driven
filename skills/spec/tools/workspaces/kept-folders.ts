import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { gitCommonDir, type Git } from "../core/git";
import { change } from "../hub/change";
import { inHub, read } from "../hub/open";
import { isDue, keptNews, keptNow, type KeptFolder } from "./kept-folders-rules";
import type { Stays } from "./stays";

// Finished folders that stay, and whether a person heard why. Whoever finds one is mostly a process in the background that
// nobody reads, so it is saved here for the next session that talks to a person.

// Somebody looked. Without `stays` nothing in it keeps it.
export interface LookedAt { path: string; branch?: string; stays?: Stays }

// Only a list for people. The rest is in the folder.
const MOST_NAMES = 200;

interface Stored { path: string; branch: string | null; why: Stays["why"]; names: string; since: number; lookedAt: number; toldAt: number | null }

const rowsIn = (db: Database, commonDir: string): KeptFolder[] =>
  db.query<Stored, [string]>("SELECT path, branch, why, names, since, looked_at AS lookedAt, told_at AS toldAt FROM kept_folders WHERE common_dir = ? ORDER BY path").all(commonDir)
    .map(({ branch, why, names, toldAt, ...row }) => ({ ...row, ...(branch !== null && { branch }), stays: { why, names: JSON.parse(names) } as Stays, ...(toldAt !== null && { toldAt }) }));

const forget = (db: Database, path: string) => db.run("DELETE FROM kept_folders WHERE path = ?", [path]);

export function keptFolders(git: Git): KeptFolder[] {
  const common = gitCommonDir(git);
  const rows = common.ok ? inHub((hub) => read(hub, (db) => rowsIn(db, common.value))) : common;
  return rows.ok ? rows.value.filter(({ path }) => existsSync(path)) : [];
}

// `isTold`: a person reads the reasons right now.
export function noteKept(git: Git, looked: readonly LookedAt[], { isTold = false, now = Date.now() } = {}): void {
  const common = gitCommonDir(git);
  if (!common.ok) return;
  inHub((hub) => change(hub, (db) => {
    const known = new Map(rowsIn(db, common.value).map((row) => [row.path, row]));
    for (const { path } of [...known.values()].filter((row) => !existsSync(row.path))) forget(db, path);
    for (const { stays, ...folder } of looked) {
      if (!stays) { forget(db, folder.path); continue; }
      const row = keptNow(known.get(folder.path), { ...folder, stays: { ...stays, names: stays.names.slice(0, MOST_NAMES) } as Stays }, now);
      db.run("INSERT OR REPLACE INTO kept_folders (path, common_dir, branch, why, names, since, looked_at, told_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [row.path, common.value, row.branch ?? null, row.stays.why, JSON.stringify(row.stays.names), row.since, row.lookedAt, isTold ? now : row.toldAt ?? null]);
    }
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
}

// Somebody works in it again, so it isn't finished.
export const forgetKept = (path: string): void => void inHub((hub) => change(hub, (db) => ({ ok: true, value: forget(db, path), events: "bookkeeping" })));

// What no person here heard yet, once. Only for a session that talks to one.
export function hearKept(git: Git, now = Date.now()): string[] {
  const common = gitCommonDir(git);
  if (!common.ok) return [];
  const due = (db: Database) => rowsIn(db, common.value).filter((row) => isDue(row, now) && existsSync(row.path));
  const heard = inHub((hub) => {
    const waiting = read(hub, due);
    if (!waiting.ok || !waiting.value.length) return waiting;
    return change(hub, (db) => {
      const rows = due(db);
      for (const { path } of rows) db.run("UPDATE kept_folders SET told_at = ? WHERE path = ?", [now, path]);
      return { ok: true, value: rows, events: "bookkeeping" };
    });
  });
  return heard.ok ? keptNews(heard.value) : [];
}
