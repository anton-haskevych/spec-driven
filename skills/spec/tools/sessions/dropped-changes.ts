import type { Database } from "bun:sqlite";
import { isJudgedByClaudesList } from "../runtime/identity";
import type { OpenSessions } from "./open-sessions";

// Saved changes that no longer fitted when they were sent, and who hears of each.

// The end of the news about a change that is kept whole (record/displaced.ts).
export const ALL_OF_IT_IS_HERE = "All of it is kept on this computer: `record status` shows it.";

export interface Dropped { seq: number; text: string }
interface Untold extends Dropped { at: number; session: string | null }

const untoldIn = (db: Database, project: string): Untold[] =>
  db.query<Untold, [string]>("SELECT seq, text, at, to_session AS session FROM events WHERE project = ? AND kind = 'change-dropped' AND told_at IS NULL ORDER BY seq").all(project);

// Its own.
export const droppedOf = (db: Database, project: string, session: string | undefined): Dropped[] =>
  untoldIn(db, project).filter((each) => each.session === (session ?? null)).map(({ seq, text }) => ({ seq, text: `Your ${text}` }));

// What was written for one session: about its unsaved work (sessions/saved-edits-rules.ts), and about changes that replaced
// others (sync/who-is-told.ts), and about a claim that was taken back (sync/claim-outcome.ts).
export const newsWrittenFor = (db: Database, project: string, session: string): Dropped[] =>
  db.query<Dropped, [string, string]>("SELECT seq, text FROM events WHERE project = ? AND kind IN ('saved-edits', 'change-replaced', 'claim-lost') AND to_session = ? AND told_at IS NULL ORDER BY seq").all(project, session);

// A session that nobody can judge has that long to ask for itself.
const UNJUDGED_MS = 24 * 60 * 60_000;

// Those of sessions that won't ask any more, for whoever works here next.
export function droppedOfClosed(db: Database, project: string, reader: string | undefined, open: OpenSessions, now: number): Dropped[] {
  const others = untoldIn(db, project).filter(({ session }) => session !== (reader ?? null));
  if (!others.length) return [];
  const running = open();
  return others.flatMap(({ seq, text, session, at }) => {
    const isJudged = running && session !== null && isJudgedByClaudesList(session);
    if (isJudged ? running.has(session) : session !== null && now - at <= UNJUDGED_MS) return [];
    const maker = session === null ? "Nobody knows which session made it." : isJudged ? `Session ${session} made it and is closed.` : `Session ${session} made it and did not ask for a day.`;
    return [{ seq, text: `The ${text} ${maker}${text.endsWith(ALL_OF_IT_IS_HERE) ? "" : " Make it again if it still matters."}` }];
  });
}
