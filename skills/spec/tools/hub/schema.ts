import type { Database } from "bun:sqlite";

// Raise SCHEMA when tables are added. Only add tables and columns, because older sessions keep writing.
export const SCHEMA = 1;
// Raise this when an older plugin would write wrongly. A hub whose min_writer is higher refuses this version.
export const WRITER = 1;

interface Table {
  columns: string;
  // Where the rows come from after the file was damaged.
  comesBackFrom: "a new hub" | "the remote" | "the sessions" | "the damaged file";
}

type TableName = "meta" | "projects" | "clones" | "events" | "unsent";

const TABLES: Record<TableName, Table> = {
  meta: { comesBackFrom: "a new hub", columns: "key TEXT PRIMARY KEY, value TEXT NOT NULL" },
  projects: { comesBackFrom: "the sessions", columns: "id TEXT PRIMARY KEY, remote TEXT" },
  clones: { comesBackFrom: "the sessions", columns: "common_dir TEXT PRIMARY KEY, project TEXT NOT NULL, main_dir TEXT NOT NULL" },
  events: {
    comesBackFrom: "a new hub",
    columns: `seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, project TEXT NOT NULL, spec TEXT, phase TEXT,
      kind TEXT NOT NULL, person TEXT, by_session TEXT, to_session TEXT, text TEXT NOT NULL`,
  },
  unsent: {
    comesBackFrom: "the damaged file",
    columns: `id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, common_dir TEXT NOT NULL, kind TEXT NOT NULL,
      args TEXT NOT NULL, actor TEXT NOT NULL, made_at INTEGER NOT NULL, attempt TEXT, last_error TEXT`,
  },
};

export const copiedTables = Object.entries(TABLES).filter(([, table]) => table.comesBackFrom === "the damaged file").map(([name]) => name);

export function schemaOf(db: Database): number {
  return db.query<{ user_version: number }, []>("PRAGMA user_version").get()?.user_version ?? 0;
}

export function addMissingTables(db: Database): void {
  for (const [name, { columns }] of Object.entries(TABLES)) db.run(`CREATE TABLE IF NOT EXISTS ${name} (${columns})`);
  db.run(`PRAGMA user_version = ${SCHEMA}`);
}

export function readMeta(db: Database, key: "hub_id" | "min_writer"): string | undefined {
  return db.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key = ?").get(key)?.value;
}

export function writeMeta(db: Database, key: "hub_id" | "min_writer", value: string): void {
  db.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [key, value]);
}
