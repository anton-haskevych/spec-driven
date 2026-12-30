import type { Database } from "bun:sqlite";
import type { Result } from "../core/result";
import type { NewEvent } from "./event-kinds";
import { giveBack, holding, isHeld, LEASE_LOST, renew, take, type Lease } from "./lease";
import { onHub, refuseOldPlugin, refuseReplaced, type Hub } from "./open";
import { projectOf } from "./project-id";
import { CLOUD_WRITER, FIRST_WRITER, readMeta, writeMeta } from "./schema";

export interface Unsent {
  project: string;
  commonDir: string;
  kind: string;
  args: unknown;
  actor: string;
  marker: string;
  // What its author saw (record/unsent.ts).
  madeOn?: unknown;
  // The first version that can read it. Older ones are stopped with it, on the whole computer.
  needsWriter?: number;
}

export interface FolderRow {
  path: string;
  head: string;
  main: string;
  mergeBase: string;
  committed: string;
  edited: string | null;
  editedSpecs: string | null;
  checkedAt: number | null;
  busy: number;
  unreadAt: number | null;
  unreadWhy: string | null;
}

export interface MainDocuments {
  // What they replace, as the caller read it.
  was: string | null;
  tip: string;
  layout: number;
  files: ReadonlyMap<string, string | null>;
  // Absent: `files` are all there are.
  gone?: readonly string[];
}

// A refusal undoes everything the edit did. "bookkeeping" says openly that nobody needs to hear about this one.
export type Edit<T> = { ok: true; value: T; events: readonly NewEvent[] | "bookkeeping"; unsent?: readonly Unsent[] } | { ok: false; reason: string };

// For facts that people or sessions care about: the state, its events and what to send, all or nothing.
// The edit is synchronous and calls no Git, host or network, because every other writer waits for it.
export function change<T>(hub: Hub, edit: (db: Database) => Edit<T>): Result<T> {
  return write(hub, (db) => {
    const before = changesOf(db);
    const result = edit(db);
    if (result instanceof Promise) throw Error("a hub change must be synchronous");
    if (!result.ok) return result;
    const events = result.events === "bookkeeping" ? [] : result.events;
    if (result.events !== "bookkeeping" && !events.length && (result.unsent?.length || changesOf(db) !== before)) throw Error("a hub change needs an event");
    const at = Date.now();
    for (const event of events) addEvent(db, event, at);
    for (const row of result.unsent ?? []) addUnsent(db, row, at);
    return { ok: true, value: result.value };
  });
}

const KEEP_MS = 14 * 24 * 60 * 60 * 1000;

// Writes that nobody needs to hear about. Each has a name and does one thing.
export const bookkeeping = {
  // From now on every version from before the second move out of files is refused, on the whole computer. Answers since when
  // that is so. 0: none could ever write this hub.
  stopOlderPlugins(hub: Hub, now: number): Result<number> {
    return write(hub, (db) => {
      if (Number(readMeta(db, "min_writer")) < FIRST_WRITER) {
        writeMeta(db, "min_writer", String(FIRST_WRITER));
        writeMeta(db, "min_writer_since", String(now));
      }
      return { ok: true, value: Number(readMeta(db, "min_writer_since") ?? 0) };
    });
  },
  // The same for every version that doesn't know workers in Claude's cloud. True: this was the first time here. The time above
  // stays, because workers are judged by it that wrote files.
  stopPluginsWithoutCloud(hub: Hub): Result<boolean> {
    return write(hub, (db) => {
      const isFirst = Number(readMeta(db, "min_writer")) < CLOUD_WRITER;
      if (isFirst) writeMeta(db, "min_writer", String(CLOUD_WRITER));
      return { ok: true, value: isFirst };
    });
  },
  rememberClone(hub: Hub, clone: { commonDir: string; mainDir: string; origin?: string }): Result<string> {
    const { id, remote } = projectOf(clone.origin, clone.commonDir);
    return write(hub, (db) => {
      db.run("INSERT INTO projects (id, remote) VALUES (?, ?) ON CONFLICT (id) DO NOTHING", [id, remote ?? null]);
      db.run(`INSERT INTO clones (common_dir, project, main_dir) VALUES (?, ?, ?)
        ON CONFLICT (common_dir) DO UPDATE SET project = excluded.project, main_dir = excluded.main_dir`, [clone.commonDir, id, clone.mainDir]);
      return { ok: true, value: id };
    });
  },
  // Nothing when somebody else has it, unless `replaces` says that this one goes before that holder.
  takeLease(hub: Hub, name: string, holder: string, now: number, ms: number, replaces: (holder: string) => boolean = () => false): Result<Lease | undefined> {
    const taken = bookkeeping.takeLeases(hub, [name], holder, now, ms, replaces);
    return taken.ok ? { ok: true, value: taken.value[0] } : taken;
  },
  // Those of them that nobody else has.
  takeLeases(hub: Hub, names: readonly string[], holder: string, now: number, ms: number, replaces: (holder: string) => boolean = () => false): Result<readonly Lease[]> {
    return write(hub, (db) => ({ ok: true, value: names.flatMap((name) => {
      const held = holding(db, name, now);
      if (held && replaces(held.holder)) giveBack(db, held);
      return take(db, name, holder, now, ms) ?? [];
    }) }));
  },
  renewLease(hub: Hub, lease: Lease, now: number, ms: number): Result<boolean> {
    return write(hub, (db) => ({ ok: true, value: renew(db, lease, now, ms) }));
  },
  giveBackLease(hub: Hub, lease: Lease): Result<void> {
    return bookkeeping.giveBackLeases(hub, [lease]);
  },
  giveBackLeases(hub: Hub, leases: readonly Lease[]): Result<void> {
    return write(hub, (db) => {
      for (const lease of leases) giveBack(db, lease);
      return { ok: true, value: undefined };
    });
  },
  // The parts of a project that were read and stored, and when those reads began. A time never goes back.
  markRead(hub: Hub, project: string, at: Partial<Record<"record" | "claims" | "main", number>>, lease?: Lease): Result<void> {
    return write(hub, (db) => {
      if (lease && !isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
      db.run("INSERT INTO synced (project) VALUES (?) ON CONFLICT (project) DO NOTHING", [project]);
      db.run(`UPDATE synced SET record_at = max(coalesce(record_at, 0), ?), claims_at = max(coalesce(claims_at, 0), ?),
        main_at = max(coalesce(main_at, 0), ?) WHERE project = ?`, [at.record ?? 0, at.claims ?? 0, at.main ?? 0, project]);
      return { ok: true, value: undefined };
    });
  },
  // How the last round went. The time of the first failure stays until one succeeds.
  markTried(hub: Hub, project: string, at: number, problem?: string): Result<void> {
    return write(hub, (db) => {
      db.run(`INSERT INTO synced (project, tried_at, problem, problem_since) VALUES (?1, ?2, ?3, CASE WHEN ?3 IS NULL THEN NULL ELSE ?2 END)
        ON CONFLICT (project) DO UPDATE SET tried_at = ?2, problem = ?3,
          problem_since = CASE WHEN ?3 IS NULL THEN NULL ELSE coalesce(problem_since, ?2) END`, [project, at, problem ?? null]);
      return { ok: true, value: undefined };
    });
  },
  // GitHub was asked. An answer has a time of its own (`storePulls`), so a question without one never makes the PRs look fresh.
  markPullsAsked(hub: Hub, project: string, at: number, problem?: string): Result<void> {
    return write(hub, (db) => {
      db.run(`INSERT INTO synced (project, prs_tried_at, prs_problem) VALUES (?1, ?2, ?3)
        ON CONFLICT (project) DO UPDATE SET prs_tried_at = ?2, prs_problem = ?3`, [project, at, problem ?? null]);
      return { ok: true, value: undefined };
    });
  },
  // Rounds ask GitHub about these until they are settled. One that was settled is read once more when the caller saw it
  // open at `since`, after that reading.
  watchPulls(hub: Hub, project: string, numbers: readonly number[], since: number): Result<void> {
    return write(hub, (db) => {
      for (const number of numbers) db.run(`INSERT INTO pulls (project, number) VALUES (?, ?)
        ON CONFLICT (project, number) DO UPDATE SET state = NULL WHERE state <> 'OPEN' AND coalesce(seen_at, 0) <= ?`, [project, number, since]);
      return { ok: true, value: undefined };
    });
  },
  noteMainFolder(hub: Hub, commonDir: string, judged: string, behind: number): Result<void> {
    return write(hub, (db) => {
      db.run("UPDATE main_folders SET judged = ?, behind = ? WHERE common_dir = ?", [judged, behind, commonDir]);
      return { ok: true, value: undefined };
    });
  },
  forgetMainFolder(hub: Hub, commonDir: string): Result<void> {
    return write(hub, (db) => {
      db.run("DELETE FROM main_folders WHERE common_dir = ?", [commonDir]);
      return { ok: true, value: undefined };
    });
  },
  // Somebody else may have brought them to another tip meanwhile. Then theirs stay.
  keepMainDocuments(hub: Hub, project: string, { was, tip, layout, files, gone }: MainDocuments): Result<void> {
    return write(hub, (db) => {
      const { changes } = db.run("UPDATE synced SET docs_tip = ?, docs_layout = ? WHERE project = ? AND docs_tip IS ?", [tip, layout, project, was]);
      if (!changes) return { ok: true, value: undefined };
      if (!gone) db.run("DELETE FROM main_documents WHERE project = ?", [project]);
      for (const path of gone ?? []) db.run("DELETE FROM main_documents WHERE project = ? AND path = ?", [project, path]);
      const put = db.query("INSERT OR REPLACE INTO main_documents (project, path, body) VALUES (?, ?, ?)");
      for (const [path, body] of files) put.run(project, path, body);
      return { ok: true, value: undefined };
    });
  },
  // Looks overlap, and each row counts for itself: a look that began earlier never replaces what a later one read. A row that
  // is removed wrongly, or comes back, costs one more read.
  rememberFolders(hub: Hub, commonDir: string, began: number, rows: readonly FolderRow[], gone: readonly string[]): Result<void> {
    return write(hub, (db) => {
      for (const path of gone) db.run("DELETE FROM folders WHERE common_dir = ? AND path = ?", [commonDir, path]);
      for (const { path, head, main, mergeBase, committed, edited, editedSpecs, checkedAt, busy, unreadAt, unreadWhy } of rows) db.run(`INSERT INTO folders
        (path, common_dir, head, main, merge_base, committed, edited, edited_specs, checked_at, busy, unread_at, unread_why) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        ON CONFLICT (path) DO UPDATE SET common_dir = excluded.common_dir, head = excluded.head, main = excluded.main, merge_base = excluded.merge_base,
          committed = excluded.committed, edited = excluded.edited, edited_specs = excluded.edited_specs, checked_at = excluded.checked_at, busy = excluded.busy,
          unread_at = excluded.unread_at, unread_why = excluded.unread_why
        WHERE common_dir <> excluded.common_dir OR (coalesce(checked_at, 0) <= ?13 AND (head <> excluded.head OR coalesce(excluded.checked_at, 0) >= coalesce(checked_at, 0)))`,
      [path, commonDir, head, main, mergeBase, committed, edited, editedSpecs, checkedAt, busy, unreadAt, unreadWhy, began]);
      return { ok: true, value: undefined };
    });
  },
  // The session these were addressed to has read them.
  markTold(hub: Hub, events: readonly number[], at: number): Result<void> {
    return write(hub, (db) => {
      for (const seq of events) db.run("UPDATE events SET told_at = ? WHERE seq = ?", [at, seq]);
      return { ok: true, value: undefined };
    });
  },
  // What a person told a crew, and who ran it, leaves some time after the crew finished.
  pruneInstructions(hub: Hub, now: number): Result<void> {
    return write(hub, (db) => {
      for (const table of ["run_instructions", "run_overseers", "rotations"])
        db.run(`DELETE FROM ${table} WHERE run IN (SELECT id FROM runs WHERE state = 'finished' AND finished_at < ?)`, [now - KEEP_MS]);
      return { ok: true, value: undefined };
    });
  },
  // The newest event stays, so the numbers a session remembers keep their meaning.
  pruneEvents(hub: Hub, now: number): Result<void> {
    return write(hub, (db) => {
      db.run(`DELETE FROM events WHERE seq < (SELECT max(seq) FROM events)
        AND seq < coalesce((SELECT min(seq) FROM events WHERE at >= ?), (SELECT max(seq) FROM events))`, [now - KEEP_MS]);
      return { ok: true, value: undefined };
    });
  },
};

function write<T>(hub: Hub, work: (db: Database) => Result<T>): Result<T> {
  return onHub(hub, () => {
    const { db } = hub;
    db.run("PRAGMA query_only = OFF");
    try {
      db.run("BEGIN IMMEDIATE");
      refuseReplaced(hub);
      refuseOldPlugin(db);
      const result = work(db);
      db.run(result.ok ? "COMMIT" : "ROLLBACK");
      // A file with a damaged header can't be locked while it is replaced, so this change may be in the old one only.
      if (result.ok) refuseReplaced(hub);
      return result;
    } finally {
      // A full disk has already undone it.
      if (db.inTransaction) db.run("ROLLBACK");
      db.run("PRAGMA query_only = ON");
    }
  });
}

function changesOf(db: Database): number {
  return db.query<{ n: number }, []>("SELECT total_changes() AS n").get()?.n ?? 0;
}

export const stopsOlder = (db: Database, needsWriter: number): boolean => Number(readMeta(db, "min_writer")) < needsWriter;

function addEvent(db: Database, event: NewEvent, at: number): void {
  db.run("INSERT INTO events (at, project, spec, phase, kind, person, by_session, to_session, text, machine) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [at, event.project, event.spec ?? null, event.phase ?? null, event.kind, event.person ?? null, event.bySession ?? null, event.toSession ?? null, event.text, event.machine ?? null]);
}

function addUnsent(db: Database, row: Unsent, at: number): void {
  db.run("INSERT INTO unsent (project, common_dir, kind, args, actor, made_at, marker, needs_writer, made_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [row.project, row.commonDir, row.kind, JSON.stringify(row.args), row.actor, at, row.marker, row.needsWriter ?? null, row.madeOn === undefined ? null : JSON.stringify(row.madeOn)]);
  if (row.needsWriter !== undefined && stopsOlder(db, row.needsWriter)) writeMeta(db, "min_writer", String(row.needsWriter));
}
