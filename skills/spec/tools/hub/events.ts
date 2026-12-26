import type { Database } from "bun:sqlite";
import type { Result } from "../core/result";
import { EVENT_KINDS, type EventKind, type HubEvent } from "./event-kinds";
import { read, type Hub } from "./open";

// A place in one hub's events. Numbers of a replaced hub mean nothing in the next one.
export interface Cursor {
  hub: string;
  seq: number;
}

export interface News {
  // The cursor's place is gone: read the whole state, then go on from `next`.
  reload: boolean;
  events: HubEvent[];
  // Remember it only after the news was delivered.
  next: Cursor;
}

export type Wanted = (event: HubEvent) => boolean;

interface EventRow {
  seq: number;
  at: number;
  project: string;
  spec: string | null;
  phase: string | null;
  kind: string;
  person: string | null;
  by_session: string | null;
  machine: string | null;
  to_session: string | null;
  text: string;
}

export function eventsAfter(hub: Hub, cursor: Cursor, wanted: Wanted = () => true): Result<News> {
  return read(hub, (db) => {
    const { oldest, newest } = db.query<{ oldest: number | null; newest: number | null }, []>(
      "SELECT (SELECT min(seq) FROM events) AS oldest, (SELECT max(seq) FROM events) AS newest").get()!;
    const next = { hub: hub.id, seq: newest ?? 0 };
    if (cursor.hub !== hub.id || cursor.seq < (oldest ?? 1) - 1) return { reload: true, events: [], next };
    return { reload: false, events: rowsAfter(db, cursor.seq).flatMap(knownEvent).filter(wanted), next };
  });
}

// The newest event of one project, or of all.
export function newestEvent(hub: Hub, project?: string): Result<number> {
  return read(hub, (db) => db.query<{ seq: number | null }, [string | null]>("SELECT max(seq) AS seq FROM events WHERE ?1 IS NULL OR project = ?1").get(project ?? null)?.seq ?? 0);
}

function rowsAfter(db: Database, seq: number): EventRow[] {
  return db.query<EventRow, [number]>(
    "SELECT seq, at, project, spec, phase, kind, person, by_session, to_session, text, machine FROM events WHERE seq > ? ORDER BY seq").all(seq);
}

function isKnown(kind: string): kind is EventKind {
  return EVENT_KINDS.some((known) => known === kind);
}

function knownEvent({ kind, spec, phase, person, by_session, to_session, machine, ...row }: EventRow): HubEvent[] {
  if (!isKnown(kind)) return [];
  return [{ ...row, kind, ...(spec && { spec }), ...(phase && { phase }), ...(person && { person }),
    ...(by_session && { bySession: by_session }), ...(machine && { machine }), ...(to_session && { toSession: to_session }) }];
}
