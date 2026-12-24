import type { Database } from "bun:sqlite";
import { prClaimGroup } from "../claims/pr-claim";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { read, type Hub } from "../hub/open";
import type { Copy, Place } from "./saved-copy";
import type { Told } from "./saved-edits-rules";
import { sameHost } from "./session-doc";

// The folders phases were worked on here. A row outlives its claim: it is how this computer knows that a session lost its
// phase, and which copies of unsaved edits are its own to replace and delete.

interface Work extends Place { project: string; session: string; person: string; host: string; folder: string }

export interface PhaseFolder extends Work {
  isReleased: boolean;
  // The end of the newest turn. Nobody asked yet: absent.
  askedAt?: number;
  // The first one that nothing was sent after.
  lateSince?: number;
  copy?: Copy;
  told: Told;
  // Copies of others that were restored here.
  restored: string[];
}

interface Stored extends Work { released: 0 | 1; askedAt: number | null; lateSince: number | null; copy: string | null; told: string | null; restored: string | null }

const COLUMNS = "project, spec, phase, folder, session, person, host, released, asked_at AS askedAt, late_since AS lateSince, copy, told, restored";
const KEY = "project = ? AND spec = ? AND phase = ? AND folder = ?";
const ASKED = "asked_at > coalesce(done_at, 0)";
const keyOf = ({ project, spec, phase, folder }: Omit<Work, "session" | "person" | "host">) => [project, spec, phase, folder];

export function phaseFoldersIn(db: Database, project: string, onlyAsked = false): PhaseFolder[] {
  return db.query<Stored, [string]>(`SELECT ${COLUMNS} FROM phase_folders WHERE project = ? ${onlyAsked ? `AND ${ASKED}` : ""} ORDER BY asked_at`).all(project)
    .map(({ released, askedAt, lateSince, copy, told, restored, ...work }) => ({ ...work, isReleased: released === 1, told: told === null ? {} : JSON.parse(told),
      restored: restored === null ? [] : JSON.parse(restored), ...(askedAt !== null && { askedAt }), ...(lateSince !== null && { lateSince }), ...(copy !== null && { copy: JSON.parse(copy) }) }));
}

export const phaseFolders = (hub: Hub, project: string): Result<PhaseFolder[]> => read(hub, (db) => phaseFoldersIn(db, project));

export const isWorkAsked = (db: Database, project: string): boolean => db.query(`SELECT 1 FROM phase_folders WHERE project = ? AND ${ASKED}`).get(project) !== null;

const quietly = (hub: Hub, work: (db: Database) => void): Result<void> => change(hub, (db) => {
  work(db);
  return { ok: true, value: undefined, events: "bookkeeping" };
});

// The session has the phase from now on, and works on it in this folder.
function putWork(db: Database, work: Work): void {
  if (prClaimGroup(work.phase) !== undefined) return;
  db.run(`INSERT INTO phase_folders (project, spec, phase, folder, session, person, host, released) VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    ON CONFLICT DO UPDATE SET session = excluded.session, released = 0 WHERE session <> excluded.session OR released`, [...keyOf(work), work.session, work.person, work.host]);
}

export const workHere = (hub: Hub, work: Work): Result<void> => quietly(hub, (db) => putWork(db, work));

// ?1 is now.
const ASK = `UPDATE phase_folders SET late_since = CASE WHEN ${ASKED} THEN late_since ELSE ?1 END, asked_at = max(?1, coalesce(done_at, 0) + 1)`;

// A turn of this session ended, or a long one goes on and the last time is `every` ago. Answers with the projects that have
// something to look after.
export function turnEnded(db: Database, session: string, host: string, now: number, every = 0): string[] {
  const claims = db.query<Work, [string]>("SELECT project, spec, phase, session, person, machine AS host, cwd AS folder FROM claims WHERE session = ? AND cwd <> ''").all(session).filter((claim) => sameHost(claim.host, host));
  // A claim that an older version took has no row yet.
  for (const claim of claims) putWork(db, claim);
  const due = "session = ?2 AND NOT released AND (asked_at IS NULL OR asked_at <= ?3)";
  const asked = db.query<{ project: string }, [number, string, number]>(`${ASK} WHERE ${due} RETURNING project`).all(now, session, now - every);
  return [...new Set(asked.map(({ project }) => project))];
}

// It gave the phase back. What it left is looked after once more, and with nothing left the row goes.
export const leaveFolder = (hub: Hub, { project, spec, phase, session }: Omit<Work, "person" | "host" | "folder">, now: number): Result<void> => quietly(hub, (db) => {
  db.run(`${ASK}, released = 1 WHERE project = ?2 AND spec = ?3 AND phase = ?4 AND session = ?5`, [now, project, spec, phase, session]);
});

export interface Settled { copy: Copy | undefined; told: Told; news?: NewEvent[] }

// Everything that was asked for until `askedAt` is done. A turn that ended meanwhile asks again.
export const settleFolder = (hub: Hub, row: PhaseFolder, { copy, told, news = [] }: Settled): Result<void> => change(hub, (db) => {
  if (row.isReleased && !copy) db.run(`DELETE FROM phase_folders WHERE ${KEY} AND released AND asked_at = ?`, [...keyOf(row), row.askedAt ?? 0]);
  db.run(`UPDATE phase_folders SET copy = ?, told = ?, done_at = ?, late_since = CASE WHEN asked_at > ? THEN asked_at END WHERE ${KEY}`,
    [copy ? JSON.stringify(copy) : null, JSON.stringify(told), row.askedAt ?? 0, row.askedAt ?? 0, ...keyOf(row)]);
  return { ok: true, value: undefined, events: news.length ? news : "bookkeeping" };
});

// The remote didn't answer, so it stays asked for.
export const noteTold = (hub: Hub, row: PhaseFolder, { told, news }: Pick<Settled, "told"> & { news: NewEvent[] }): Result<void> => change(hub, (db) => {
  db.run(`UPDATE phase_folders SET told = ? WHERE ${KEY}`, [JSON.stringify(told), ...keyOf(row)]);
  return { ok: true, value: undefined, events: news.length ? news : "bookkeeping" };
});

export const noteRestored = (hub: Hub, row: PhaseFolder, sha: string): Result<void> =>
  quietly(hub, (db) => void db.run(`UPDATE phase_folders SET restored = json_insert(coalesce(restored, '[]'), '$[#]', ?) WHERE ${KEY}`, [sha, ...keyOf(row)]));

// Its copy is gone from the remote.
export const forgetFolder = (hub: Hub, row: PhaseFolder): Result<void> => quietly(hub, (db) => {
  if (row.isReleased) db.run(`DELETE FROM phase_folders WHERE ${KEY} AND released`, keyOf(row));
  else db.run(`UPDATE phase_folders SET copy = NULL WHERE ${KEY}`, keyOf(row));
});

// Why this session can't go on with a phase it had here: somebody else has it now, or nobody. Undefined: it still has it, or
// never had it. After a rebuild the claims are empty until they were read again.
export function lostPhaseOf(hub: Hub, project: string, session: string, { spec, phase }: Place): string | undefined {
  const found = read(hub, (db) => db.query<{ session: string | null; by: string | null }, [string, string, string, string]>(`SELECT claims.session, claims.person AS by
    FROM phase_folders AS mine JOIN projects ON projects.id = mine.project LEFT JOIN synced ON synced.project = mine.project
      LEFT JOIN claims ON claims.project = mine.project AND claims.spec = mine.spec AND claims.phase = mine.phase
    WHERE mine.project = ? AND mine.session = ? AND mine.spec = ? AND mine.phase = ? AND NOT released AND (remote IS NULL OR claims_at > 0)`).get(project, session, spec, phase));
  if (!found.ok || !found.value || found.value.session === session) return undefined;
  const { by } = found.value;
  return `this session no longer has phase ${phase} of ${spec}, ${by === null ? "and nobody has it now. Read who went on with it, then take it again" : `${by} does. What is in this folder stays, and is copied to origin`}`;
}

// The same for whoever pushes the branch of a folder. A session that has another phase there goes on with that one.
export function lostWorkIn(hub: Hub, project: string, session: string, folder: string): string | undefined {
  const rows = phaseFolders(hub, project);
  const lost = rows.ok ? rows.value.filter((row) => row.folder === folder && row.session === session && !row.isReleased).map((row) => lostPhaseOf(hub, project, session, row)) : [];
  return lost.includes(undefined) ? undefined : lost[0];
}
