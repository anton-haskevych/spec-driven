import type { Database } from "bun:sqlite";
import { RELEASE_MS, releaseOf, type ClaimRow } from "../claims/claim-row";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import { holding, take, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { leaveFolderIn } from "./phase-folders";

// What sessions that closed still have on the remote. Nobody waits for it: it is noted here, and whoever sends gives it back
// once everything the session saved is there (sync/give-back.ts).

interface Closed { project: string; session: string; commonDir: string; person: string; host: string }

export interface Closing extends Closed {
  // Absent: this is the session itself, whose document goes from the board.
  phase?: { spec: string; phase: string };
  // The newest commit that has to be on origin first. Absent: they were all there.
  head?: string;
  askedAt: number;
}

interface Stored extends Closed { spec: string; phase: string; head: string | null; askedAt: number }

export function closingsIn(db: Database, project: string, session?: string): Closing[] {
  // The session itself comes after its phases.
  return db.query<Stored, [string, string | null]>(`SELECT project, session, spec, phase, common_dir AS commonDir, person, host, head, asked_at AS askedAt FROM closings
    WHERE project = ?1 AND (?2 IS NULL OR session = ?2) ORDER BY phase = '', asked_at`).all(project, session ?? null)
    .map(({ spec, phase, head, ...row }) => ({ ...row, ...(phase && { phase: { spec, phase } }), ...(head !== null && { head }) }));
}

export const closingsOf = (hub: Hub, project: string, session?: string): Result<Closing[]> => read(hub, (db) => closingsIn(db, project, session));

export const isClosing = (db: Database, project: string): boolean => db.query("SELECT 1 FROM closings WHERE project = ?").get(project) !== null;

// The phases of a session that go back. Its folders are looked after once more, in the same change: from here on it gave
// them back, whenever its process dies.
export function givePhasesBack(hub: Hub, closed: Closed, claims: readonly Pick<ClaimRow, "spec" | "phase">[], head: string | undefined, now: number): Result<void> {
  return change(hub, (db) => {
    for (const { spec, phase } of claims) {
      put(db, { ...closed, spec, phase, head: head ?? null, askedAt: now });
      leaveFolderIn(db, { project: closed.project, session: closed.session, spec, phase }, now);
    }
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

export function endLater(hub: Hub, closed: Closed, now: number): Result<void> {
  return change(hub, (db) => (put(db, { ...closed, spec: "", phase: "", head: null, askedAt: now }), { ok: true, value: undefined, events: "bookkeeping" }));
}

// A second `finish` doesn't know the commits of the first one any more.
function put(db: Database, { project, session, spec, phase, commonDir, person, host, head, askedAt }: Stored): void {
  db.run(`INSERT INTO closings (project, session, spec, phase, common_dir, person, host, head, asked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET asked_at = excluded.asked_at, head = coalesce(excluded.head, head)`, [project, session, spec, phase, commonDir, person, host, head, askedAt]);
}

export function forgetClosing(hub: Hub, closing: Closing): Result<void> {
  return change(hub, (db) => (drop(db, closing), { ok: true, value: undefined, events: "bookkeeping" }));
}

const HERE = "project = ? AND session = ? AND spec = ? AND phase = ?";
const keyOf = ({ project, session, phase }: Pick<Closing, "project" | "session" | "phase">) => [project, session, phase?.spec ?? "", phase?.phase ?? ""];
const drop = (db: Database, closing: Pick<Closing, "project" | "session" | "phase">) => void db.run(`DELETE FROM closings WHERE ${HERE}`, keyOf(closing));

// The session takes the phase again. Refused while its claim is being deleted. That and `beginGivingBack` are decided in
// one change each, so one of the two always sees the other.
export function keepPhase(hub: Hub, { project, session, ...phase }: { project: string; session: string; spec: string; phase: string }, now: number): Result<void> {
  return change(hub, (db) => {
    const isGoing = db.query(`SELECT 1 FROM closings WHERE ${HERE}`).get(...keyOf({ project, session, phase })) !== null;
    if (isGoing && holding(db, releaseOf({ project, ...phase }), now)) return { ok: false, reason: "you gave it back, and that is under way. Try again in a moment" };
    if (isGoing) drop(db, { project, session, phase });
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

// Undefined: the session took it again, or somebody else is at it.
export function beginGivingBack(hub: Hub, closing: Closing, claim: ClaimRow, by: string, now: number): Result<Lease | undefined> {
  return change(hub, (db) => {
    const isWanted = db.query(`SELECT 1 FROM closings WHERE ${HERE}`).get(...keyOf(closing)) !== null;
    return { ok: true, value: isWanted ? take(db, releaseOf(claim), by, now, RELEASE_MS) : undefined, events: "bookkeeping" };
  });
}
