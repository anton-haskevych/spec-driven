import type { Database } from "bun:sqlite";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { Hub } from "../hub/open";
import type { Heard, Listener } from "./news-rules";

// The sessions that want news about a spec, and what each was last told. Reading one asks nothing but the hub, because a
// hook does it at every step.

export interface ListenerRow extends Listener {
  id: string;
  project: string;
  // Undefined: it was not told anything yet, because nobody had read the board.
  told?: { heard: Heard; stamp: string; hub: string; seq: number };
}

export interface Place { heard: Heard; stamp: string; seq: number }

interface Stored { id: string; project: string; spec: string; phase: string | null; heard: string | null; stamp: string | null; hub: string | null; seq: number | null }

export function listenerIn(db: Database, id: string): ListenerRow | undefined {
  const row = db.query<Stored, [string]>("SELECT id, project, spec, phase, heard, stamp, told_hub AS hub, told_seq AS seq FROM listeners WHERE id = ?").get(id);
  if (!row) return undefined;
  const { phase, heard, stamp, hub, seq, ...rest } = row, known = heard === null ? undefined : parseJson(heard);
  return { ...rest, ...(phase !== null && { phase }), ...(known !== undefined && stamp !== null && hub !== null && { told: { heard: known as Heard, stamp, hub, seq: seq ?? 0 } }) };
}

export interface Seen {
  // Moves when anything did that a listener can hear about.
  stamp: string;
  // After a rebuild the board and the claims are empty until each was read again, and nobody knows the project until a
  // command runs in it.
  isRead: boolean;
  // What a whole spec needs is in main's documents, and those are read last.
  knowsNeeds: boolean;
}

export function seenBy(db: Database, hub: string, { project, spec, phase, told }: Omit<ListenerRow, "id">): Seen {
  const row = db.query<{ isKnown: number; remote: string | null; record: number | null; claims: number | null; tip: string | null; main: string | null; docs: string | null; holder: string | null }, [string, string, string | null]>(`SELECT
      EXISTS (SELECT 1 FROM projects WHERE id = ?1) AS isKnown, (SELECT remote FROM projects WHERE id = ?1) AS remote, record_at AS record, claims_at AS claims, record_tip AS tip, main_tip AS main, docs_tip AS docs,
      (SELECT session || remote_sha FROM claims WHERE project = ?1 AND spec = ?2 AND phase = ?3) AS holder
    FROM (SELECT 1) LEFT JOIN synced ON project = ?1`).get(project, spec, phase ?? null);
  return { stamp: JSON.stringify([hub, row?.tip, row?.docs, row?.holder]), knowsNeeds: !row?.main || !!row.docs,
    isRead: row?.isKnown ? !row.remote || (!!row.record && !!row.claims) : !told || told.hub === hub };
}

// From now on it hears about this spec. `place`: how things stood before it was shown anything. A session that listens to
// the spec already keeps its own, so nothing in between is lost. Only that a phase is its own it knows from here on.
export function saveListener(hub: Hub, row: Omit<ListenerRow, "told">, place: Place | undefined, now: number): Result<void> {
  return change(hub, (db) => {
    const { id, project, spec, phase } = row, known = listenerIn(db, id);
    if (known?.project === project && known.spec === spec && known.told) {
      const { heard } = known.told, hasPhase = phase !== undefined && (phase !== known.phase || place?.heard.holder === id);
      // Without its stamp the next hook compares everything, also when who had the phase before has it again.
      if (hasPhase) db.run("UPDATE listeners SET phase = ?, heard = ?, stamp = '' WHERE id = ?", [phase, JSON.stringify({ ...heard, holder: place?.heard.holder }), id]);
      db.run("UPDATE listeners SET seen_at = ? WHERE id = ?", [now, id]);
    } else db.run("INSERT OR REPLACE INTO listeners (id, project, spec, phase, heard, stamp, told_hub, told_seq, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [id, project, spec, phase ?? null, place ? JSON.stringify(place.heard) : null, place?.stamp ?? null, place ? hub.id : null, place?.seq ?? null, now]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

// It gave the phase back, so who takes it next is no news to it.
export function leavePhase(hub: Hub, id: string, spec: string, phase: string): Result<void> {
  return change(hub, (db) => {
    db.run("UPDATE listeners SET phase = NULL, heard = json_remove(heard, '$.holder') WHERE id = ? AND spec = ? AND phase = ?", [id, spec, phase]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

// What it was told just now. Another hook of the session can have been faster, and then its place stays.
export function markHeard(hub: Hub, { id, spec, phase, told }: ListenerRow, place: Place | undefined, dropped: readonly number[], now: number): Result<void> {
  return change(hub, (db) => {
    if (place) db.run(`UPDATE listeners SET heard = ?, stamp = ?, told_hub = ?, told_seq = ?, seen_at = ? WHERE id = ? AND spec = ? AND phase IS ? AND stamp IS ?`,
      [JSON.stringify(place.heard), place.stamp, hub.id, place.seq, now, id, spec, phase ?? null, told?.stamp ?? null]);
    for (const seq of dropped) db.run("UPDATE events SET told_at = ? WHERE seq = ?", [now, seq]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

export interface Dropped { seq: number; text: string }

// Its own saved changes that no longer fitted when they were sent.
export const droppedIn = (db: Database, project: string, session: string | undefined): Dropped[] =>
  db.query<Dropped, [string, string | null]>(`SELECT seq, text FROM events WHERE project = ? AND kind = 'change-dropped' AND to_session IS ? AND told_at IS NULL ORDER BY seq`).all(project, session ?? null);

const FORGOTTEN_MS = 60 * 24 * 60 * 60 * 1000;

export function forgetOldListeners(hub: Hub, now: number): Result<void> {
  return change(hub, (db) => {
    db.run("DELETE FROM listeners WHERE seen_at < ?", [now - FORGOTTEN_MS]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}
