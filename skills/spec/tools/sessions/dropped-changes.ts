import type { Database } from "bun:sqlite";
import { codexThread } from "../runtime/identity";
import type { OpenSessions } from "./open-sessions";

// Saved changes that no longer fitted when they were sent, and who hears of each.

export interface Dropped { seq: number; text: string }
interface Untold extends Dropped { at: number; session: string | null }

const untoldIn = (db: Database, project: string): Untold[] =>
  db.query<Untold, [string]>("SELECT seq, text, at, to_session AS session FROM events WHERE project = ? AND kind = 'change-dropped' AND told_at IS NULL ORDER BY seq").all(project);

// Its own.
export const droppedOf = (db: Database, project: string, session: string | undefined): Dropped[] =>
  untoldIn(db, project).filter((each) => each.session === (session ?? null)).map(({ seq, text }) => ({ seq, text: `Your ${text}` }));

// A session that nobody can judge has that long to ask for itself.
const UNJUDGED_MS = 24 * 60 * 60_000;

// Those of sessions that won't ask any more, for whoever works here next.
export function droppedOfClosed(db: Database, project: string, reader: string | undefined, open: OpenSessions, now: number): Dropped[] {
  const others = untoldIn(db, project).filter(({ session }) => session !== (reader ?? null));
  if (!others.length) return [];
  const running = open();
  const isClosed = ({ session, at }: Untold) => session === null || (running && codexThread(session) === undefined ? !running.has(session) : now - at > UNJUDGED_MS);
  return others.filter(isClosed).map(({ seq, text, session }) => ({ seq,
    text: `The ${text} ${session === null ? "Nobody knows which session made it." : `Session ${session} made it and is closed.`} Make it again if it still matters.` }));
}
