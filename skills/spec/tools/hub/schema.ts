import { CLAIMS_NOW, claimTables } from "./claim-tables";
import { DOCUMENT_WRITER, documentTables } from "./document-tables";
import type { Database } from "bun:sqlite";

// Raise SCHEMA when tables or columns are added. Only add tables and columns, because older sessions keep writing.
// Of two branches the one that merges second takes a number above both, or a hub that the first one opened never gets its columns.
export const SCHEMA = 37;
// Raise this when an older plugin would write wrongly. A hub whose min_writer is higher refuses this version.
export const WRITER = DOCUMENT_WRITER;
export const COVERAGE_WRITER = 7;
export const REFILL_WRITER = 6;
export const DESTINATION_WRITER = 5;
// What a hub asks for from its start. Version 3 only adds that a worker in Claude's cloud is one, and versions before it take
// such a worker for one that is gone. So they are stopped by the first cloud launch on a computer, not by the release.
export const FIRST_WRITER = 2;
export const CLOUD_WRITER = 3;
// Version 4 reads board changes that say what they were made on. Versions before it would drop them, so the first such change
// that is saved on a computer stops them (`unsent.needs_writer`).
export const BASED_ON_WRITER = 4;

interface Table {
  columns: string;
  indexes?: Record<string, string>;
  // What is saved together with a change of this table, also by an older version that doesn't know of it.
  triggers?: Record<string, string>;
  // Where the rows come from after the file was damaged.
  comesBackFrom: "a new hub" | "the remote" | "the sessions" | "the folders" | "the damaged file";
}

type TableName = keyof typeof documentTables | keyof typeof claimTables | "meta" | "projects" | "clones" | "events" | "unsent" | "displaced_changes"
  | "release_checks" | "doc_conflicts" | "doc_receipts" | "publications" | "leases" | "synced" | "judged_projects" | "git_answers" | "documents" | "pulls" | "branches" | "remote_refs" | "cloud_tips" | "cloud_observations" | "main_folders" | "folders" | "kept_folders" | "main_documents"
  | "listeners" | "phase_folders" | "closings" | "run_overseers" | "runs" | "workers" | "slot_queue" | "run_notes" | "crew_questions" | "run_instructions" | "rotations" | "moves";

const LIVE = "state IN ('starting', 'uncertain', 'started')";

const NOW_MS = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";

// A chat has one mark, whichever crew it runs. So a crew that starts again in the same chat doesn't hear again what was dealt with.
const nextOverseer = (run: "NEW" | "runs", at: string) => `INSERT INTO run_overseers (run, n, session, home, from_at, noted_through)
  SELECT ${run}.id, (SELECT coalesce(max(n), 0) + 1 FROM run_overseers WHERE run = ${run}.id), ${run}.overseer, ${run}.home, ${at},
    (SELECT noted_through FROM run_overseers WHERE session = ${run}.overseer AND noted_through IS NOT NULL ORDER BY rowid DESC LIMIT 1)`;

const TABLES: Record<TableName, Table> = {
  ...documentTables,
  meta: { comesBackFrom: "a new hub", columns: "key TEXT PRIMARY KEY, value TEXT NOT NULL" },
  projects: { comesBackFrom: "the sessions", columns: "id TEXT PRIMARY KEY, remote TEXT" },
  clones: { comesBackFrom: "the sessions", columns: "common_dir TEXT PRIMARY KEY, project TEXT NOT NULL, main_dir TEXT NOT NULL" },
  events: {
    comesBackFrom: "a new hub",
    columns: `seq INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, project TEXT NOT NULL, spec TEXT, phase TEXT,
      kind TEXT NOT NULL, person TEXT, by_session TEXT, to_session TEXT, text TEXT NOT NULL, told_at INTEGER, machine TEXT`,
    indexes: { untold: "INDEX untold ON events (to_session) WHERE to_session IS NOT NULL AND told_at IS NULL" },
  },
  // Changes of the board that aren't on the remote yet, saved by record/unsent.ts. `marker` finds the change in the record's
  // history. `judged_tip` is the board for which it had to wait, and `last_error` says why. Versions before `needs_writer` can't read it.
  // `made_on` is what its author saw.
  unsent: {
    comesBackFrom: "the damaged file",
    columns: `id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, common_dir TEXT NOT NULL, kind TEXT NOT NULL,
      args TEXT NOT NULL, actor TEXT NOT NULL, made_at INTEGER NOT NULL, marker TEXT, judged_tip TEXT, last_error TEXT, needs_writer INTEGER, made_on TEXT`,
  },
  // Changes whose text must not get lost though the board has no place for them any more, saved by record/displaced.ts as they
  // were. `shown_to` are the sessions that read the whole text, as JSON. The change with the marker `settled_by` deals with it.
  displaced_changes: {
    comesBackFrom: "the damaged file",
    columns: `id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, common_dir TEXT NOT NULL, kind TEXT NOT NULL, args TEXT NOT NULL,
      actor TEXT NOT NULL, made_at INTEGER NOT NULL, marker TEXT, reason TEXT NOT NULL, displaced_at INTEGER NOT NULL, shown_to TEXT NOT NULL, settled_by TEXT`,
  },
  publications: {
    comesBackFrom: "the damaged file",
    columns: "common_dir TEXT, branch TEXT, key TEXT NOT NULL, sender TEXT, progress TEXT, at INTEGER NOT NULL, PRIMARY KEY (common_dir, branch)",
  },
  doc_conflicts: { comesBackFrom: "the damaged file", columns: "owner TEXT PRIMARY KEY, capture TEXT NOT NULL" },
  doc_receipts: {
    comesBackFrom: "the damaged file",
    columns: "common_dir TEXT, origin TEXT, branch TEXT, path TEXT, base TEXT NOT NULL, source TEXT NOT NULL, landed TEXT NOT NULL, PRIMARY KEY (common_dir, origin, branch, path)",
  },
  release_checks: { comesBackFrom: "the remote", columns: `project TEXT, sha TEXT, number INTEGER, head TEXT, checked INTEGER, merged TEXT,
    settled INTEGER, runs TEXT, reason TEXT, files TEXT, PRIMARY KEY (project, sha)` },
  // A row stays when its lease is given back, so epochs only grow.
  leases: { comesBackFrom: "a new hub", columns: "name TEXT PRIMARY KEY, holder TEXT NOT NULL, epoch INTEGER NOT NULL, until INTEGER NOT NULL" },
  // How far each part of a project was read. The times say when the read began. GitHub answers for itself: `prs_at` is its
  // last answer, `prs_tried_at` the last question, and `prs_problem` why there was none. `left_at` is of `remote_refs`.
  synced: {
    comesBackFrom: "the remote",
    columns: `project TEXT PRIMARY KEY, record_tip TEXT, record_at INTEGER, claims_at INTEGER, prs_at INTEGER, main_name TEXT, main_tip TEXT, main_at INTEGER,
      tried_at INTEGER, problem TEXT, problem_since INTEGER, prs_tried_at INTEGER, prs_problem TEXT, release_problem TEXT, docs_tip TEXT, docs_layout INTEGER, left_at INTEGER`,
  },
  // What the last settle of a project saw, per number of its rules, saved by sync/judged-projects.ts. `started_for` is the read
  // of the PRs somebody started one for. From `again_at` on one starts though nothing moved, and without it with the next read. `unanswerable` are
  // the questions about merges that its clone could not answer, as JSON. Without it not everything was asked. `stuck` are the specs it
  // could not judge or write, as JSON (sync/stuck-specs-rules.ts), and `failure` is what went wrong, as Git or the board said it.
  judged_projects: { comesBackFrom: "a new hub", columns: "project TEXT, rules INTEGER, started_for INTEGER NOT NULL, stamp TEXT, again_at INTEGER, unanswerable TEXT, stuck TEXT, failure TEXT, PRIMARY KEY (project, rules)" },
  // What Git said about commits, saved by plan/git-answer-store.ts. Every clone and version reads it. With `main_tip` it is about that main.
  git_answers: { comesBackFrom: "a new hub", columns: "project TEXT, question TEXT, about TEXT, against TEXT, answer TEXT NOT NULL, main_tip TEXT, PRIMARY KEY (project, question, about, against)" },
  // Only what the remote confirmed.
  documents: { comesBackFrom: "the remote", columns: "project TEXT, path TEXT, version TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (project, path)" },
  ...claimTables,
  // A row without a state is a PR somebody waits for and nobody has read yet. `answer` is what GitHub said, CI included.
  pulls: {
    comesBackFrom: "the remote",
    columns: `project TEXT, number INTEGER, branch TEXT, head TEXT, state TEXT, draft INTEGER, review TEXT, review_ids TEXT, held INTEGER,
      seen_at INTEGER, answer TEXT, PRIMARY KEY (project, number)`,
  },
  // `gone`: origin had it once and doesn't any more.
  branches: { comesBackFrom: "the remote", columns: "project TEXT, name TEXT, tip TEXT NOT NULL, gone INTEGER, PRIMARY KEY (project, name)" },
  // Every branch and every copy of unsaved work that origin has, saved by sync/remote-refs.ts. Rounds of versions before it don't
  // read them. Only the ids: a commit may be missing in a clone.
  remote_refs: { comesBackFrom: "the remote", columns: "project TEXT, ref TEXT, tip TEXT NOT NULL, PRIMARY KEY (project, ref)" },
  cloud_observations: { comesBackFrom: "the remote", columns: "project TEXT, branch TEXT, tip TEXT, read_at INTEGER NOT NULL, PRIMARY KEY (project, branch)" },
  cloud_tips: { comesBackFrom: "the remote", columns: "project TEXT, branch TEXT, tip TEXT NOT NULL, seen_at INTEGER NOT NULL, PRIMARY KEY (project, branch)" },
  // What keeps a clone's main folder behind, and for which commits that was worked out.
  main_folders: { comesBackFrom: "the remote", columns: "common_dir TEXT PRIMARY KEY, judged TEXT NOT NULL, in_the_way TEXT NOT NULL, behind INTEGER NOT NULL" },
  // The spec documents of main at `synced.docs_tip`, saved by mainline/main-documents.ts. One without a body is only known to be there.
  main_documents: { comesBackFrom: "the remote", columns: "project TEXT, path TEXT, body TEXT, PRIMARY KEY (project, path)" },
  // What each folder of a clone holds beside main, saved by workspaces/folder-store.ts. Lists are JSON. Without `checked_at`
  // nobody read its files. It is unknown while `unread_at`, the last try that failed, is newer than that. An older version
  // reads the folder and leaves `unread_at` as it is.
  folders: {
    comesBackFrom: "the folders",
    columns: `path TEXT PRIMARY KEY, common_dir TEXT NOT NULL, head TEXT NOT NULL, main TEXT NOT NULL, merge_base TEXT NOT NULL, committed TEXT NOT NULL,
      edited TEXT, edited_specs TEXT, checked_at INTEGER, busy INTEGER NOT NULL, unread_at INTEGER, unread_why TEXT`,
  },
  // Finished folders that nobody removes, and why, saved by workspaces/kept-folders.ts. `names` is JSON. Without `told_at` no
  // person heard of it.
  kept_folders: {
    comesBackFrom: "the folders",
    columns: `path TEXT PRIMARY KEY, common_dir TEXT NOT NULL, branch TEXT, why TEXT NOT NULL, names TEXT NOT NULL, since INTEGER NOT NULL,
      looked_at INTEGER NOT NULL, told_at INTEGER`,
  },
  // Sessions that want news about a spec, saved by sessions/listeners.ts. `heard` is what each was last told. It was true at
  // `stamp`, and `told_seq` was the newest event of the hub `told_hub` then.
  listeners: {
    comesBackFrom: "the damaged file",
    columns: `id TEXT PRIMARY KEY, project TEXT NOT NULL, spec TEXT NOT NULL, phase TEXT, heard TEXT, stamp TEXT, told_hub TEXT, told_seq INTEGER,
      seen_at INTEGER NOT NULL`,
  },
  // Where each phase was worked on here, saved by sessions/phase-folders.ts. What is only in that folder leaves when somebody
  // asked for it after `done_at`, and `late_since` says since when. `copy` is the newest copy of its edits on the remote.
  // `lost` are the sessions that had the phase there before and lost it.
  phase_folders: {
    comesBackFrom: "the damaged file",
    columns: `project TEXT, spec TEXT, phase TEXT, folder TEXT, session TEXT NOT NULL, person TEXT NOT NULL, host TEXT NOT NULL, released INTEGER NOT NULL,
      asked_at INTEGER, late_since INTEGER, done_at INTEGER, copy TEXT, told TEXT, aside TEXT, restored TEXT, lost TEXT, PRIMARY KEY (project, spec, phase, folder)`,
    indexes: { folders_of_session: "INDEX folders_of_session ON phase_folders (session)" },
  },
  // What sessions that closed still have on the remote, saved by sessions/closings.ts: a phase each, and without a phase their
  // document on the board. `head` is the newest commit that has to be there first.
  closings: {
    comesBackFrom: "the damaged file",
    columns: `project TEXT, session TEXT, spec TEXT, phase TEXT, common_dir TEXT NOT NULL, person TEXT NOT NULL, host TEXT NOT NULL, head TEXT,
      asked_at INTEGER NOT NULL, revision TEXT, saves TEXT, PRIMARY KEY (project, session, spec, phase)`,
  },
  // Every session that ran a crew, in order, written by the triggers of `runs`. `noted_through` is the last message of that chat
  // that was dealt with, saved by crew/overseer/instruction-store.ts. It stands before `runs`, so after damage it is copied first.
  run_overseers: {
    comesBackFrom: "the damaged file",
    columns: "run TEXT, n INTEGER, session TEXT NOT NULL, home TEXT, from_at INTEGER NOT NULL, until_at INTEGER, noted_through TEXT, PRIMARY KEY (run, n)",
  },
  // One column per field of CrewRun and Worker (crew/rules/crews.ts), saved by crew/crew-store.ts.
  runs: {
    comesBackFrom: "the damaged file",
    columns: `id TEXT PRIMARY KEY, project TEXT NOT NULL, common_dir TEXT NOT NULL, spec TEXT, overseer TEXT, home TEXT, runner TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('running', 'paused', 'finished')), workers INTEGER NOT NULL, babysitters INTEGER NOT NULL,
      started_at INTEGER NOT NULL, finished_at INTEGER, cloud_workers INTEGER, cloud_refill TEXT`,
    indexes: { one_open_run: "UNIQUE INDEX one_open_run ON runs (common_dir, coalesce(spec, '')) WHERE state <> 'finished'" },
    triggers: {
      overseer_began: `AFTER INSERT ON runs WHEN NEW.overseer IS NOT NULL AND NEW.state <> 'finished' AND NOT EXISTS (SELECT 1 FROM run_overseers WHERE run = NEW.id)
        BEGIN ${nextOverseer("NEW", NOW_MS)}; END`,
      overseer_changed: `AFTER UPDATE OF overseer ON runs WHEN OLD.overseer IS NOT NEW.overseer
        BEGIN UPDATE run_overseers SET until_at = ${NOW_MS} WHERE run = NEW.id AND until_at IS NULL; ${nextOverseer("NEW", NOW_MS)} WHERE NEW.overseer IS NOT NULL; END`,
    },
  },
  workers: {
    comesBackFrom: "the damaged file",
    columns: `id TEXT PRIMARY KEY, project TEXT NOT NULL, run TEXT, host TEXT NOT NULL, kind TEXT NOT NULL, spec TEXT NOT NULL, target TEXT NOT NULL,
      title TEXT NOT NULL, made_at INTEGER NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('starting', 'uncertain', 'started', 'ended', 'released', 'withdrawn')),
      slot INTEGER CHECK (slot BETWEEN 1 AND 6), cwd TEXT, branch TEXT, launch TEXT, sender TEXT, sent_at INTEGER, thread TEXT, digest TEXT,
      session TEXT, turn TEXT, entered_at INTEGER, claimed_at INTEGER, message TEXT, shutdown TEXT, left_at INTEGER, left_why TEXT, closing TEXT, astray INTEGER, cloud TEXT, move_to_cloud TEXT, known_instructions TEXT`,
    indexes: {
      one_worker_per_target: `UNIQUE INDEX one_worker_per_target ON workers (project, spec, kind, target) WHERE ${LIVE}`,
      one_worker_per_folder: `UNIQUE INDEX one_worker_per_folder ON workers (cwd) WHERE ${LIVE} AND cwd IS NOT NULL`,
      one_worker_per_slot: `UNIQUE INDEX one_worker_per_slot ON workers (slot) WHERE ${LIVE} AND slot IS NOT NULL`,
    },
  },
  slot_queue: { comesBackFrom: "the damaged file", columns: "position INTEGER PRIMARY KEY, run TEXT NOT NULL UNIQUE, target TEXT NOT NULL, offered_until INTEGER" },
  // What a crew remembers from one tick to the next, saved by crew/run-notes.ts.
  run_notes: { comesBackFrom: "the damaged file", columns: "run TEXT PRIMARY KEY, seen TEXT, told TEXT, plan TEXT, unsaid TEXT" },
  crew_questions: {
    comesBackFrom: "the damaged file",
    columns: `run TEXT, number INTEGER, spec TEXT, phase TEXT, text TEXT NOT NULL, asked_at INTEGER NOT NULL, answer TEXT, answered_at INTEGER,
      PRIMARY KEY (run, number)`,
  },
  // One column per field of Instruction (crew/rules/instructions.ts), saved by crew/overseer/instruction-store.ts. Lists are JSON.
  run_instructions: {
    comesBackFrom: "the damaged file",
    columns: `id TEXT PRIMARY KEY, run TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('instruction', 'promise')), spec TEXT, phase TEXT, for_workers INTEGER,
      words TEXT NOT NULL, meaning TEXT NOT NULL, why TEXT, replaces TEXT NOT NULL, said_in TEXT NOT NULL, ended_at INTEGER, by_session TEXT NOT NULL, made_at INTEGER NOT NULL`,
  },
  // One column per field of Rotation (crew/rules/rotation.ts), saved by crew/crew-store.ts together with the crew.
  rotations: {
    comesBackFrom: "the damaged file",
    columns: `id TEXT PRIMARY KEY, run TEXT NOT NULL, n INTEGER NOT NULL, by_overseer TEXT NOT NULL, title TEXT NOT NULL,
      stage TEXT NOT NULL CHECK (stage IN ('starting', 'started', 'cancelled', 'done')), sender TEXT NOT NULL, start TEXT, session TEXT, why TEXT, made_at INTEGER NOT NULL`,
    indexes: { one_open_rotation: "UNIQUE INDEX one_open_rotation ON rotations (run) WHERE stage IN ('starting', 'started')" },
  },
  // Which clone's old files are in the hub, and what nobody there has heard about that yet (crew/move/news.ts). Written
  // together with their rows.
  moves: { comesBackFrom: "the damaged file", columns: "common_dir TEXT, move TEXT, at INTEGER NOT NULL, news TEXT, PRIMARY KEY (common_dir, move)" },
};

export const copiedTables = Object.entries(TABLES).filter(([, table]) => table.comesBackFrom === "the damaged file").map(([name]) => name);

export function schemaOf(db: Database): number {
  return db.query<{ user_version: number }, []>("PRAGMA user_version").get()?.user_version ?? 0;
}

export function addWhatIsMissing(db: Database): void {
  for (const [name, { columns, indexes, triggers }] of Object.entries(TABLES)) {
    db.run(`CREATE TABLE IF NOT EXISTS ${name} (${columns})`);
    addMissingColumns(db, name, columns);
    for (const index of Object.values(indexes ?? {})) db.run(`CREATE ${index.replace("INDEX", "INDEX IF NOT EXISTS")}`);
    for (const [trigger, does] of Object.entries(triggers ?? {})) db.run(`CREATE TRIGGER IF NOT EXISTS ${trigger} ${does}`);
  }
  for (const step of CLAIMS_NOW) db.run(step);
  // Crews that were started before anybody wrote this down.
  db.run(`${nextOverseer("runs", "runs.started_at")} FROM runs WHERE overseer IS NOT NULL AND state <> 'finished' AND id NOT IN (SELECT run FROM run_overseers)`);
  db.run(`PRAGMA user_version = ${SCHEMA}`);
}

// SQLite works out which columns the text names, so nothing here has to.
function addMissingColumns(db: Database, table: string, columns: string): void {
  db.run(`CREATE TEMP TABLE wanted (${columns.replace("AUTOINCREMENT", "")})`);
  const missing = db.query<{ name: string; type: string }, [string]>(`SELECT name, type FROM pragma_table_info('wanted', 'temp')
    WHERE name NOT IN (SELECT name FROM pragma_table_info(?, 'main'))`).all(table);
  db.run("DROP TABLE temp.wanted");
  for (const { name, type } of missing) db.run(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
}

type MetaKey = "hub_id" | "min_writer" | "min_writer_since";

export function readMeta(db: Database, key: MetaKey): string | undefined {
  return db.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key = ?").get(key)?.value;
}

export function writeMeta(db: Database, key: MetaKey, value: string): void {
  db.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [key, value]);
}
