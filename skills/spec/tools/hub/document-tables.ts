import type { Database } from "bun:sqlite";

export const DOCUMENT_WRITER = 8;

export const documentTables = {
  document_saves: {
    comesBackFrom: "the damaged file",
    columns: `seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, project TEXT NOT NULL, common_dir TEXT NOT NULL,
      spec TEXT NOT NULL, session TEXT NOT NULL, capture TEXT NOT NULL, expected TEXT, proposal TEXT, landed TEXT, reason TEXT,
      held INTEGER NOT NULL DEFAULT 0, cleanup TEXT`,
    indexes: { saves_by_project: "INDEX saves_by_project ON document_saves(project, spec, landed)" },
  },
  document_starts: {
    comesBackFrom: "the damaged file",
    columns: `id TEXT PRIMARY KEY, project TEXT NOT NULL, spec TEXT NOT NULL, saves TEXT NOT NULL, request TEXT NOT NULL,
      identity TEXT, result TEXT, reason TEXT`,
  },
} as const;

export function waitingForDocuments(db: Database, project: string, spec: string, session?: string) {
  return !!db
    .query(
      `SELECT 1 FROM document_saves WHERE project=? AND spec=? AND landed IS NULL
    AND (?3 IS NULL OR session=?3)`,
    )
    .get(project, spec, session ?? null);
}

export function pendingDocumentWork(db: Database, project: string, spec: string) {
  return waitingForDocuments(db, project, spec) ||
    !!db.query("SELECT 1 FROM document_starts WHERE project=? AND spec=? AND result IS NULL").get(project, spec);
}
