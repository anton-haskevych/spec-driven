import type { Database } from "bun:sqlite";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { read, type Hub } from "../hub/open";
import { displace, settledBy } from "./displaced";
import { readAuthor, type SavedAuthor } from "./saved-author";
import { fromStored, kindOf } from "./change-kinds";
import { UNKNOWN_COMMAND } from "./next-group";
import { isPlainObject, parseDoc } from "./document";

// The board changes of this computer that the remote doesn't have yet.

// What somebody asked for, so it can be planned again on a newer board.
export interface SavedChange extends SavedAuthor {
  command: string;
  args: unknown;
}

export interface UnsentChange extends SavedChange {
  id: number;
  // The clone it was made in. Only that one has the commit of a tick for sure.
  commonDir: string;
  marker: string;
  madeAt: number;
  // Why it couldn't be sent when somebody last tried.
  problem?: string;
  deniedAt?: string;
  // It waits for something on the board, not for the remote.
  held: boolean;
  // Absent: an older version saved it.
  madeOn?: MadeOn;
}

// What the author of a change saw of the documents it changes, and the board they were on. It is there to tell people what a
// change replaced, never to refuse one.
export interface MadeOn { tip: string; docs: Readonly<Record<string, unknown>> }

function readMadeOn(text: string | null): { madeOn?: MadeOn } {
  const saved = text === null ? undefined : parseDoc(text);
  return isPlainObject(saved) && typeof saved.tip === "string" && isPlainObject(saved.docs) ? { madeOn: { tip: saved.tip, docs: saved.docs } } : {};
}

interface Row { id: number; commonDir: string; kind: string; args: string; actor: string; marker: string; madeAt: number; problem: string | null; held: 0 | 1; seen: string | null }

// Older senders must still see a pending change. A judged_tip would let them release its claim.
function problemOf(text: string | null) {
  if (!text) return {};
  const saved = text.startsWith("{") && parseDoc(text);
  if (isPlainObject(saved) && typeof saved.deniedAt === "string" && typeof saved.reason === "string")
    return { deniedAt: saved.deniedAt, problem: saved.reason };
  return { problem: text };
}

export function unsentIn(db: Database, project: string): UnsentChange[] {
  return db.query<Row, [string]>(`SELECT id, common_dir AS commonDir, kind, args, actor, marker, made_at AS madeAt, last_error AS problem, judged_tip IS NOT NULL AS held, made_on AS seen
    FROM unsent WHERE project = ? ORDER BY id`).all(project).map(({ kind, args, actor, problem, held, seen, ...row }) =>
    ({ ...row, ...fromStored({ command: kind, args: parseDoc(args) }), ...readAuthor(parseDoc(actor)), held: held === 1, ...readMadeOn(seen), ...problemOf(problem) }));
}

export const unsentChanges = (hub: Hub, project: string): Result<UnsentChange[]> => read(hub, (db) => unsentIn(db, project));

// What only this computer has to know about a change that is saved.
export interface Saving {
  // The first version that can read it.
  needsWriter?: number;
  // The displaced changes that it deals with.
  settles?: readonly number[];
  // Of something that must not happen twice, however often it is asked for. Absent: a new one.
  marker?: string;
  // Its arguments with what only the plan could settle, such as the number of a new phase. Asked after it ran.
  settledArgs?: () => unknown;
  // What its author saw, when that was earlier than now.
  madeOn?: Pick<MadeOn, "docs">;
}

export type MarkedChange = SavedChange & Pick<UnsentChange, "marker" | "madeAt">;

// Changes that an older version saved elsewhere. They go before everything that waits already, because that was made after
// them and has the last word.
export function bringIn(db: Database, { project, commonDir }: { project: string; commonDir: string }, changes: readonly MarkedChange[]): void {
  const first = db.query<{ id: number | null }, []>("SELECT min(id) AS id FROM unsent").get()?.id ?? undefined;
  for (const [index, { command, args, marker, madeAt, ...author }] of changes.entries())
    db.run("INSERT INTO unsent (id, project, common_dir, kind, args, actor, made_at, marker) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [first === undefined ? null : first - changes.length + index, project, commonDir, command, JSON.stringify(args), JSON.stringify(author), madeAt, marker]);
}

// Whether somebody has to try. One that waits for something on the board is tried again when the board moved,
// and one that an older version didn't know as soon as this one does.
export function isLeftToSend(db: Database, project: string): boolean {
  const waiting = db.query<{ kind: string; args: string; problem: string | null; judged: string | null; tip: string | null }, [string]>(`SELECT kind, args, last_error AS problem, judged_tip AS judged,
    (SELECT record_tip FROM synced WHERE project = ?1) AS tip FROM unsent WHERE project = ?1`).iterate(project);
  for (const { kind, args, problem, judged, tip } of waiting) {
    const isDue = judged === null || judged !== tip || (problem === UNKNOWN_COMMAND && kindOf(fromStored({ command: kind, args: parseDoc(args) }).command));
    if (isDue && problemOf(problem).deniedAt !== tip) return true;
  }
  return false;
}

// True when it waited here.
export function stopWaiting(db: Database, project: string, marker: string): boolean {
  settledBy(db, project, marker);
  return db.run("DELETE FROM unsent WHERE project = ? AND marker = ?", [project, marker]).changes > 0;
}

export interface Waiting { id: number; reason: string; deniedAt?: string }

// `tip`: the board it was judged by. Absent: nothing on the board holds it, so the next try can work.
export function noteWaiting(hub: Hub, waiting: readonly Waiting[], tip?: string): Result<void> {
  return change(hub, (db) => {
    for (const { id, reason, deniedAt } of waiting) {
      const problem = deniedAt ? JSON.stringify({ deniedAt, reason }) : reason;
      db.run("UPDATE unsent SET last_error = ?, judged_tip = ? WHERE id = ?", [problem, tip ?? null, id]);
    }
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

// Changes that will never be sent. One without news was on the board already. `keptBecause`: all of it stays here.
export function giveUp(hub: Hub, given: readonly { id: number; news?: NewEvent; keptBecause?: string }[]): Result<void> {
  return change(hub, (db) => {
    for (const { id, keptBecause } of given) if (keptBecause !== undefined) displace(db, id, keptBecause, Date.now());
    const gone = given.filter(({ id }) => db.run("DELETE FROM unsent WHERE id = ?", [id]).changes > 0);
    const events = gone.flatMap(({ news }) => news ?? []);
    return { ok: true, value: undefined, events: events.length ? events : "bookkeeping" };
  });
}
