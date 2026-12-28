import { DOCUMENT_WRITER } from "./document-tables";
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import type { Result } from "../core/result";
import { hubFile, hubFolder, newestNumber, wasReplaced } from "./files";
import { isBusy, isDamage, OLD_PLUGIN, Refusal, refused, REPLACED, sqliteProblem } from "./problems";
import { copyFromDamaged, refuseNewerFile } from "./replace";
import { addWhatIsMissing, CLOUD_WRITER, DESTINATION_WRITER, FIRST_WRITER, readMeta, REFILL_WRITER, SCHEMA, schemaOf, WRITER, writeMeta } from "./schema";

const BUSY_MS = 5000;

export interface Hub {
  readonly id: string;
  readonly folder: string;
  readonly number: number;
  // Refuses every write outside change.ts (PRAGMA query_only).
  readonly db: Database;
  close(): void;
}

export function openHub(folder = hubFolder()): Result<Hub> {
  try {
    const problem = sqliteProblem(sqliteVersion(), process.platform);
    if (problem) throw new Refusal(problem);
    mkdirSync(folder, { recursive: true });
    const number = newestNumber(folder);
    return { ok: true, value: replacingDamage(folder, number, () => connect(folder, number)) ?? connect(folder, number + 1) };
  } catch (error) {
    return refused(error, folder);
  }
}

function sqliteVersion(): string {
  const db = new Database(":memory:");
  try {
    return db.query<{ version: string }, []>("SELECT sqlite_version() AS version").get()?.version ?? "0";
  } finally {
    db.close();
  }
}

function connect(folder: string, number: number): Hub {
  const db = new Database(hubFile(folder, number), { create: true });
  try {
    db.run(`PRAGMA busy_timeout = ${BUSY_MS}`);
    useWal(db);
    db.run("PRAGMA synchronous = FULL");
    if (schemaOf(db) < SCHEMA) db.transaction(() => bringUpToDate(db, folder, number)).immediate();
    refuseOldPlugin(db);
    const id = readMeta(db, "hub_id");
    if (!id) throw Error(`${hubFile(folder, number)} has no hub_id`);
    db.run("PRAGMA query_only = ON");
    return { id, folder, number, db, close: () => db.close(true) };
  } catch (error) {
    db.close();
    throw error;
  }
}

// SQLite doesn't wait for this one switch, whatever the busy timeout says. It matters only while the file is new.
function useWal(db: Database): void {
  for (const deadline = Date.now() + BUSY_MS; ;) {
    try {
      db.run("PRAGMA journal_mode = WAL");
      return;
    } catch (error) {
      if (!isBusy(error) || Date.now() > deadline) throw error;
      Bun.sleepSync(5);
    }
  }
}

// Another process may have done it while this one waited for the lock. A new file is filled here too, so whoever opens
// one that its creator didn't finish finishes it.
function bringUpToDate(db: Database, folder: string, number: number): void {
  const schema = schemaOf(db);
  if (schema >= SCHEMA) return;
  addWhatIsMissing(db);
  if (schema > 0) return;
  writeMeta(db, "hub_id", crypto.randomUUID());
  writeMeta(db, "min_writer", String(FIRST_WRITER));
  if (number > 1) withDamaged(folder, number - 1, (damaged) => copyFromDamaged(damaged, db));
  // The page that said so may be the damaged one.
  if (db.query("SELECT 1 FROM workers WHERE cloud IS NOT NULL OR move_to_cloud IS NOT NULL").get() && Number(readMeta(db, "min_writer")) < CLOUD_WRITER) writeMeta(db, "min_writer", String(CLOUD_WRITER));
  const bound = db.query("SELECT 1 FROM workers WHERE json_type(cloud, '$.profile') IS NOT NULL OR json_type(move_to_cloud, '$.destination') IS NOT NULL").get();
  if (bound && Number(readMeta(db, "min_writer")) < DESTINATION_WRITER) writeMeta(db, "min_writer", String(DESTINATION_WRITER));
  if (db.query("SELECT 1 FROM runs WHERE cloud_refill IS NOT NULL").get() && Number(readMeta(db, "min_writer")) < REFILL_WRITER)
    writeMeta(db, "min_writer", String(REFILL_WRITER));
  if (db.query("SELECT 1 FROM document_saves").get() && Number(readMeta(db, "min_writer")) < DOCUMENT_WRITER) writeMeta(db, "min_writer", String(DOCUMENT_WRITER));
  const needed = db.query<{ writer: number | null }, []>("SELECT max(needs_writer) AS writer FROM unsent").get()?.writer ?? 0;
  if (Number(readMeta(db, "min_writer")) < needed) writeMeta(db, "min_writer", String(needed));
}

function withDamaged(folder: string, number: number, look: (damaged: Database) => void): void {
  const damaged = new Database(hubFile(folder, number), { readwrite: true });
  try {
    damaged.run(`PRAGMA busy_timeout = ${BUSY_MS}`);
    look(damaged);
  } finally {
    damaged.close();
  }
}

export function refuseOldPlugin(db: Database): void {
  if (Number(readMeta(db, "min_writer")) > WRITER) throw new Refusal(OLD_PLUGIN);
}

// For a command that still writes files. It reads a hub that is there and never makes one. Where the hub can't be read,
// nothing else of ours can be written either, so that stops nobody here.
export function olderThanHub(folder = hubFolder()): string | undefined {
  try {
    const file = hubFile(folder, newestNumber(folder));
    if (!existsSync(file)) return undefined;
    const db = new Database(file, { readonly: true });
    try {
      db.run(`PRAGMA busy_timeout = ${BUSY_MS}`);
      refuseOldPlugin(db);
    } finally {
      db.close();
    }
  } catch (error) {
    return error instanceof Refusal ? error.message : undefined;
  }
}

export function refuseReplaced({ folder, number }: Hub): void {
  if (wasReplaced(folder, number)) throw new Refusal(REPLACED);
}

// Only proven damage starts a replacement, always with the number after the file that failed. Then the answer is undefined.
function replacingDamage<T>(folder: string, number: number, work: () => T): T | undefined {
  try {
    return work();
  } catch (error) {
    if (!isDamage(error)) throw error;
    withDamaged(folder, number, refuseNewerFile);
    connect(folder, number + 1).close();
    return undefined;
  }
}

// Everything that touches an open hub goes through here. Damage can show on any statement, long after opening.
export function onHub<T>(hub: Hub, work: () => Result<T>): Result<T> {
  try {
    return replacingDamage(hub.folder, hub.number, work) ?? { ok: false, reason: `The hub was damaged. ${REPLACED}` };
  } catch (error) {
    return refused(error, hub.folder);
  }
}

// For one piece of work in a process that has no hub open.
export function inHub<T>(work: (hub: Hub) => Result<T>): Result<T> {
  const hub = openHub();
  if (!hub.ok) return hub;
  try {
    return work(hub.value);
  } finally {
    hub.value.close();
  }
}

// One consistent look, also across several queries.
export function read<T>(hub: Hub, look: (db: Database) => T): Result<T> {
  return onHub(hub, () => {
    refuseReplaced(hub);
    return { ok: true, value: hub.db.transaction(() => look(hub.db)).deferred() };
  });
}
