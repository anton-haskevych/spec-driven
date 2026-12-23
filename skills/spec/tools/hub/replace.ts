import type { Database, SQLQueryBindings } from "bun:sqlite";
import { isDamage, OLD_PLUGIN, Refusal } from "./problems";
import { copiedTables, readMeta, SCHEMA, schemaOf, writeMeta } from "./schema";

type Row = Record<string, SQLQueryBindings>;

// Runs what may meet the damage. Any other error is not damage and stops the replacement.
function untilDamage<T>(work: () => T): T | undefined {
  try {
    return work();
  } catch (error) {
    if (!isDamage(error)) throw error;
    return undefined;
  }
}

// An older plugin can't read every newer file, and SQLite calls that damage too.
export function refuseNewerFile(damaged: Database): void {
  if ((untilDamage(() => schemaOf(damaged)) ?? 0) > SCHEMA) throw new Refusal(OLD_PLUGIN);
}

// Runs in the first transaction of the new file. Writers of the damaged one already see that file, and holding their
// write lock lets a change that was under way finish before the copy. A file without a readable header can't be locked.
export function copyFromDamaged(damaged: Database, fresh: Database): void {
  untilDamage(() => damaged.run("BEGIN IMMEDIATE"));
  try {
    const minWriter = Number(untilDamage(() => readMeta(damaged, "min_writer")) ?? 0);
    if (minWriter > Number(readMeta(fresh, "min_writer"))) writeMeta(fresh, "min_writer", String(minWriter));
    for (const table of copiedTables) copyRows(damaged, fresh, table);
  } finally {
    if (damaged.inTransaction) untilDamage(() => damaged.run("ROLLBACK"));
  }
}

function columnsOf(db: Database, table: string): string[] {
  return db.query<{ name: string }, []>(`PRAGMA table_info(${table})`).all().map(({ name }) => name);
}

// From both ends, so one damaged page in the middle costs only what is on it.
function copyRows(damaged: Database, fresh: Database, table: string): void {
  const readable = untilDamage(() => columnsOf(damaged, table)) ?? [];
  const columns = columnsOf(fresh, table).filter((name) => readable.includes(name));
  if (!columns.length) return;
  const insert = fresh.query(`INSERT OR IGNORE INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`);
  for (const order of ["ASC", "DESC"]) {
    untilDamage(() => {
      for (const row of damaged.query<Row, []>(`SELECT ${columns.join(", ")} FROM ${table} ORDER BY rowid ${order}`).iterate())
        insert.run(...columns.map((name) => row[name] ?? null));
    });
  }
}
