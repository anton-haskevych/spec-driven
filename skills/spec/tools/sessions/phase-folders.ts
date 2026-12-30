import type { Database } from "bun:sqlite";
import { heldBy } from "../claims/claim-row";
import { prClaimGroup } from "../claims/pr-claim";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { read, type Hub } from "../hub/open";
import type { Copy, OwnCopy, Place } from "./saved-copy";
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
  // Copies whose edits are nowhere else, as far as anybody can tell. They stay on origin until a person decided.
  aside: OwnCopy[];
  // Copies that were restored here, or that nobody wants here.
  restored: string[];
  // The sessions that lost the phase here to a later one.
  lost: string[];
}

interface Stored extends Work { released: 0 | 1; askedAt: number | null; lateSince: number | null; copy: string | null; told: string | null; aside: string | null; restored: string | null; lost: string | null }

const COLUMNS = "project, spec, phase, folder, session, person, host, released, asked_at AS askedAt, late_since AS lateSince, copy, told, aside, restored, lost";
const KEY = "project = ? AND spec = ? AND phase = ? AND folder = ?";
const ASKED = "asked_at > coalesce(done_at, 0)";
const keyOf = ({ project, spec, phase, folder }: Omit<Work, "session" | "person" | "host">) => [project, spec, phase, folder];

const idsIn = (text: string | null): string[] => text === null ? [] : JSON.parse(text);

export function phaseFoldersIn(db: Database, project: string, onlyAsked = false): PhaseFolder[] {
  return db.query<Stored, [string]>(`SELECT ${COLUMNS} FROM phase_folders WHERE project = ? ${onlyAsked ? `AND ${ASKED}` : ""} ORDER BY asked_at`).all(project)
    .map(({ released, askedAt, lateSince, copy, told, aside, restored, lost, ...work }) => ({ ...work, isReleased: released === 1, told: told === null ? {} : JSON.parse(told),
      aside: aside === null ? [] : JSON.parse(aside), restored: idsIn(restored), lost: idsIn(lost), ...(askedAt !== null && { askedAt }), ...(lateSince !== null && { lateSince }), ...(copy !== null && { copy: JSON.parse(copy) }) }));
}

export const phaseFolders = (hub: Hub, project: string): Result<PhaseFolder[]> => read(hub, (db) => phaseFoldersIn(db, project));

export const isWorkAsked = (db: Database, project: string): boolean => db.query(`SELECT 1 FROM phase_folders WHERE project = ? AND ${ASKED}`).get(project) !== null;

const quietly = (hub: Hub, work: (db: Database) => void): Result<void> => change(hub, (db) => {
  work(db);
  return { ok: true, value: undefined, events: "bookkeeping" };
});

// The session has the phase from now on, and works on it in this folder.
export function workHereIn(db: Database, work: Work): void {
  if (prClaimGroup(work.phase) !== undefined) return;
  const before = db.query<Stored, string[]>(`SELECT ${COLUMNS} FROM phase_folders WHERE ${KEY}`).get(...keyOf(work));
  const changed = before && (before.person !== work.person || !sameHost(before.host, work.host));
  if (changed && before.copy) keepAside(db, work, JSON.parse(before.copy));
  const lost = new Set(idsIn(before?.lost ?? null));
  if (before && !before.released) lost.add(before.session);
  lost.delete(work.session);
  db.run(`INSERT INTO phase_folders (project, spec, phase, folder, session, person, host, released) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0)
    ON CONFLICT DO UPDATE SET session = ?5, person = ?6, host = ?7, released = 0, lost = ?8
    WHERE session <> ?5 OR person <> ?6 OR host <> ?7 OR released`, [...keyOf(work), work.session, work.person, work.host, lost.size ? JSON.stringify([...lost]) : null]);
}

export const workHere = (hub: Hub, work: Work): Result<void> => quietly(hub, (db) => workHereIn(db, work));

// ?1 is now.
const ASK = `UPDATE phase_folders SET late_since = CASE WHEN ${ASKED} THEN late_since ELSE ?1 END, asked_at = max(?1, coalesce(done_at, 0) + 1)`;

// A turn of this session ended, or a long one goes on and the last time is `every` ago. Answers with the projects that have
// something to look after.
export function turnEnded(db: Database, session: string, host: string, now: number, every = 0): string[] {
  const claims = db.query<Work, [string]>(`SELECT project, spec, phase, session, person, machine AS host, cwd AS folder FROM claims WHERE session = ?1 AND cwd <> ''
    AND NOT EXISTS (SELECT 1 FROM closings WHERE closings.project = claims.project AND closings.spec = claims.spec AND closings.phase = claims.phase AND closings.session = ?1)`).all(session).filter((claim) => sameHost(claim.host, host));
  // Only of claims that origin has. Senders of older versions take a folder without one for lost.
  // A claim that an older version took has no row yet. One that is on its way back stays given back.
  for (const claim of claims) workHereIn(db, claim);
  const due = "session = ?2 AND NOT released AND (asked_at IS NULL OR asked_at <= ?3)";
  const asked = db.query<{ project: string }, [number, string, number]>(`${ASK} WHERE ${due} RETURNING project`).all(now, session, now - every);
  return [...new Set(asked.map(({ project }) => project))];
}

// Another phase of this session may already have copied the commits that just reached the branch.
// Let the sender check those copies again, including whether they still hold any unsaved edits.
export const recheckCopies = (hub: Hub, { project, folder, session, person, host }: PhaseFolder): Result<void> => quietly(hub, (db) => {
  db.run(`UPDATE phase_folders SET done_at = NULL WHERE project = ? AND folder = ? AND session = ?
    AND person = ? AND host = ? AND NOT released AND copy IS NOT NULL AND done_at = asked_at`, [project, folder, session, person, host]);
});

// Whatever is in this folder should leave now.
export const askForFolder = (db: Database, { project, spec, phase, folder }: Omit<Work, "session" | "person" | "host">, now: number): void =>
  void db.run(`${ASK} WHERE project = ?2 AND spec = ?3 AND phase = ?4 AND folder = ?5`, [now, project, spec, phase, folder]);

// It gave the phase back. What it left is looked after once more, and with nothing left the row goes.
export const leaveFolder = (hub: Hub, work: Leaving, now: number): Result<void> => quietly(hub, (db) => leaveFolderIn(db, work, now));

type Leaving = Omit<Work, "person" | "host" | "folder">;
export const leaveFolderIn = (db: Database, { project, spec, phase, session }: Leaving, now: number): void =>
  void db.run(`${ASK}, released = 1 WHERE project = ?2 AND spec = ?3 AND phase = ?4 AND session = ?5`, [now, project, spec, phase, session]);

export interface Settled { copy: Copy | undefined; told: Told; news?: NewEvent[] }

export function stillWorkingIn(db: Database, row: PhaseFolder): boolean {
  return db.query(`SELECT 1 FROM phase_folders WHERE ${KEY} AND session = ? AND person = ? AND host = ?`).get(...keyOf(row), row.session, row.person, row.host) !== null;
}

// Everything that was asked for until `askedAt` is done. A turn that ended meanwhile asks again.
export const settleFolder = (hub: Hub, row: PhaseFolder, { copy, told, news = [] }: Settled): Result<void> => change(hub, (db) => {
  if (!stillWorkingIn(db, row)) return { ok: true, value: undefined, events: "bookkeeping" };
  if (row.isReleased && !copy) db.run(`DELETE FROM phase_folders WHERE ${KEY} AND released AND lost IS NULL AND aside IS NULL AND asked_at = ?`, [...keyOf(row), row.askedAt ?? 0]);
  db.run(`UPDATE phase_folders SET copy = ?, told = ?, done_at = ?, late_since = CASE WHEN asked_at > ? THEN asked_at END WHERE ${KEY}`,
    [copy ? JSON.stringify(copy) : null, JSON.stringify(told), row.askedAt ?? 0, row.askedAt ?? 0, ...keyOf(row)]);
  return { ok: true, value: undefined, events: news.length ? news : "bookkeeping" };
});

// The remote didn't answer, so it stays asked for.
export const noteTold = (hub: Hub, row: PhaseFolder, { told, news }: Pick<Settled, "told"> & { news: NewEvent[] }): Result<void> => change(hub, (db) => {
  if (!stillWorkingIn(db, row)) return { ok: true, value: undefined, events: "bookkeeping" };
  db.run(`UPDATE phase_folders SET told = ? WHERE ${KEY}`, [JSON.stringify(told), ...keyOf(row)]);
  return { ok: true, value: undefined, events: news.length ? news : "bookkeeping" };
});

export const noteSettled = (hub: Hub, row: PhaseFolder, sha: string): Result<void> =>
  quietly(hub, (db) => void db.run(`UPDATE phase_folders SET restored = json_insert(coalesce(restored, '[]'), '$[#]', ?) WHERE ${KEY}`, [sha, ...keyOf(row)]));

// The next copy of this folder gets a ref of its own.
function keepAside(db: Database, row: Work, { ref, sha }: OwnCopy): void {
  db.run(`UPDATE phase_folders SET copy = NULL, aside = json_insert(coalesce(aside, '[]'), '$[#]', json(?)) WHERE ${KEY}`, [JSON.stringify({ ref, sha }), ...keyOf(row)]);
}

export const setAside = (hub: Hub, row: PhaseFolder, copy: OwnCopy, news: NewEvent[]): Result<void> => change(hub, (db) => {
  if (!stillWorkingIn(db, row)) return { ok: false, reason: "the folder changed hands" };
  keepAside(db, row, copy);
  return { ok: true, value: undefined, events: news.length ? news : "bookkeeping" };
});

// One that was set aside is gone from the remote.
export const forgetAside = (hub: Hub, row: PhaseFolder, sha: string): Result<void> => quietly(hub, (db) => {
  db.run(`UPDATE phase_folders SET aside = (SELECT nullif(json_group_array(json(value)), '[]') FROM json_each(phase_folders.aside) WHERE value ->> 'sha' <> ?) WHERE ${KEY}`, [sha, ...keyOf(row)]);
  db.run(`DELETE FROM phase_folders WHERE ${KEY} AND released AND lost IS NULL AND aside IS NULL AND copy IS NULL AND NOT ${ASKED}`, keyOf(row));
});

// Its copy is gone from the remote.
export const forgetFolder = (hub: Hub, row: PhaseFolder): Result<void> => quietly(hub, (db) => {
  if (!stillWorkingIn(db, row)) return;
  if (row.isReleased) db.run(`DELETE FROM phase_folders WHERE ${KEY} AND released AND lost IS NULL AND aside IS NULL`, keyOf(row));
  db.run(`UPDATE phase_folders SET copy = NULL WHERE ${KEY}`, keyOf(row));
});

// Why this session can't go on with a phase it had here: somebody else has it now, or nobody. Undefined: it still has it, or
// never had it. After a rebuild the claims are empty until they were read again.
export function lostPhaseOf(hub: Hub, project: string, session: string, { spec, phase }: Place): string | undefined {
  type Seen = { session: string | null; machine: string | null; person: string | null; host: string; owner: string | null };
  const found = read(hub, (db) => db.query<Seen, [string, string, string, string]>(`SELECT claims.session, claims.machine, claims.person, mine.host,
      CASE WHEN mine.session = ?4 THEN mine.person END AS owner
    FROM phase_folders AS mine JOIN projects ON projects.id = mine.project LEFT JOIN synced ON synced.project = mine.project
      LEFT JOIN claims_now AS claims ON claims.project = mine.project AND claims.spec = mine.spec AND claims.phase = mine.phase
    WHERE mine.project = ?1 AND mine.spec = ?2 AND mine.phase = ?3 AND (remote IS NULL OR claims_at > 0)
      AND ((mine.session = ?4 AND NOT released) OR EXISTS (SELECT 1 FROM json_each(mine.lost) WHERE value = ?4))
    ORDER BY mine.session = ?4 DESC`).get(project, spec, phase, session));
  if (!found.ok || !found.value) return undefined;
  const { session: token, machine, person: by, host, owner } = found.value;
  if (token && machine && by !== null && heldBy({ session: token, machine, person: by }, { session, host, ...(owner !== null && { person: owner }) })) return undefined;
  return `this session no longer has phase ${phase} of ${spec}, ${by === null ? "and nobody has it now. Read who went on with it, then take it again" : `${by} does. What is in this folder stays, and is copied to origin`}`;
}

// The same for whoever pushes the branch of a folder. A session that has another phase there goes on with that one.
export function lostWorkIn(hub: Hub, project: string, session: string, folder: string): string | undefined {
  const rows = phaseFolders(hub, project);
  const lost = rows.ok ? rows.value.filter((row) => row.folder === folder && ((row.session === session && !row.isReleased) || row.lost.includes(session))).map((row) => lostPhaseOf(hub, project, session, row)) : [];
  return lost.includes(undefined) ? undefined : lost[0];
}
