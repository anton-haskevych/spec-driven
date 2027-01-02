import type { Database } from "bun:sqlite";
import { deleteOf, heldBy, RELEASE_MS, releaseOf, type ClaimRow } from "../claims/claim-row";
import type { Result } from "../core/result";
import { waitingForDocuments } from "../hub/document-tables";
import { change } from "../hub/change";
import { holding, take, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { unsentIn } from "../record/unsent";
import { crewId } from "../runtime/identity";
import { giveBackUnsent, isClaimUnsent, keepUnsent, renewClaim, unsentClaimIn, unsentClaimsIn, type UnsentClaim } from "../claims/unsent-claims";
import { claimKey, claimsIn, releasedEvent } from "../claims/claim-store";
import { leaveFolderIn, workHereIn } from "./phase-folders";

// What sessions that closed still have on the remote. Nobody waits for it: it is noted here, and whoever sends gives it back
// once everything the session saved is there (sync/give-back.ts).

interface Closed { project: string; session: string; commonDir: string; person: string; host: string }

export interface Closing extends Closed {
  // Absent: this is the session itself, whose document goes from the board.
  phase?: { spec: string; phase: string };
  // The newest commit that has to be on origin first. Absent: they were all there.
  head?: string;
  revision?: string;
  saves?: string[];
  askedAt: number;
}

interface Stored extends Closed { spec: string; phase: string; head: string | null; askedAt: number }

// Those of claims that origin doesn't have yet are kept with the claim. An older sender would find no claim and forget them.
export function closingsIn(db: Database, project: string, session?: string): Closing[] {
  const unsent = unsentClaimsIn(db, project).flatMap((claim) => session === undefined || claim.claim.sessionId === session ? closingOfUnsent(claim) ?? [] : []);
  // The session itself comes after its phases.
  return [...unsent, ...db.query<Stored & { revision: string | null; saves: string | null }, [string, string | null]>(`SELECT project, session, spec, phase, common_dir AS commonDir, person, host, head, revision, saves, asked_at AS askedAt FROM closings
    WHERE project = ?1 AND (?2 IS NULL OR session = ?2) ORDER BY phase = '', asked_at`).all(project, session ?? null)
    .map(({ spec, phase, head, revision, saves, ...row }) => ({ ...row, ...(revision && { revision }), ...(saves && { saves: JSON.parse(saves) }), ...(phase && { phase: { spec, phase } }), ...(head !== null && { head }) }))];
}

function closingOfUnsent({ project, claim: { spec, phase, sessionId }, holder, givenBack }: UnsentClaim): Closing | undefined {
  return givenBack && { project, session: sessionId, person: holder.user, host: holder.host, phase: { spec, phase }, ...givenBack };
}

export const closingsOf = (hub: Hub, project: string, session?: string): Result<Closing[]> => read(hub, (db) => closingsIn(db, project, session));

export const isClosing = (db: Database, project: string): boolean => db.query("SELECT 1 FROM closings WHERE project = ?").get(project) !== null;

// The phases of a session that go back. Its folders are looked after once more, in the same change: from here on it gave
// them back, whenever its process dies. Answers with those that are free already, because origin never heard of them.
export function givePhasesBack(hub: Hub, commonDir: string, claims: readonly ClaimRow[], head: string | undefined, now: number, saves?: string[]): Result<string[]> {
  return change<string[]>(hub, (db) => {
    const free: ClaimRow[] = [];
    for (const claim of claims) {
      const unsent = unsentClaimIn(db, claim.project, claim);
      if (unsent) {
        if (unsent.claim.sessionId !== claim.session) return { ok: false, reason: "somebody else has it by now" };
        if (!giveBackUnsent(db, unsent, { commonDir, ...(head !== undefined && { head }), ...(saves?.length && { saves }), askedAt: now })) continue;
        free.push(claim);
        workHereIn(db, { ...claim, host: claim.machine, folder: claim.cwd });
        leaveFolderIn(db, claim, now);
        continue;
      }
      if (holding(db, releaseOf(claim), now)) return { ok: false, reason: "claim return in progress" };
      put(db, { ...claim, commonDir, host: claim.machine, head: head ?? null, askedAt: now }, saves);
      leaveFolderIn(db, claim, now);
    }
    return { ok: true, value: free.map(({ phase }) => phase), events: free.length ? free.map(releasedEvent) : "bookkeeping" };
  });
}

// Origin has the claim now. So a session that gave it back meanwhile gets its closing, and its folder is looked after.
export function closeSentClaim(db: Database, unsent: UnsentClaim, now: number): void {
  const closing = closingOfUnsent(unsent);
  if (!closing?.phase) return;
  const { phase: at, head, saves, ...rest } = closing;
  put(db, { ...rest, ...at, head: head ?? null }, saves);
  leaveFolderIn(db, { project: rest.project, session: rest.session, ...at }, now);
}

// What it said about itself and nobody sent yet goes at once, or it would come after the end.
export function endLater(hub: Hub, closed: Closed, now: number): Result<void> {
  return change(hub, (db) => (forgetRegistrations(db, closed), put(db, { ...closed, spec: "", phase: "", head: null, askedAt: now }), { ok: true, value: undefined, events: "bookkeeping" }));
}

function forgetRegistrations(db: Database, { project, session }: Closed): void {
  for (const { id, command, actor } of unsentIn(db, project)) if (command === "session" && actor && crewId(actor.ref) === session) db.run("DELETE FROM unsent WHERE id = ?", [id]);
}

// A second `finish` doesn't know the commits of the first one any more.
function put(db: Database, { project, session, spec, phase, commonDir, person, host, head, askedAt }: Stored, linked: string[] = []): void {
  const saves = db.query<{id:string}, [string,string,string]>(`SELECT id FROM document_saves WHERE project=? AND session=? AND (?3='' OR spec=?3) AND landed IS NULL`)
    .all(project, session, spec).map(row => row.id);
  for (const id of linked) if (!saves.includes(id)) saves.push(id);
  db.run(`INSERT INTO closings (project, session, spec, phase, common_dir, person, host, head, asked_at, revision, saves) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET asked_at=excluded.asked_at, head=coalesce(excluded.head, head), revision=excluded.revision, saves=excluded.saves`,
    [project, session, spec, phase, commonDir, person, host, head, askedAt, crypto.randomUUID(), saves.length ? JSON.stringify(saves) : null]);
}

export function forgetClosing(hub: Hub, closing: Closing): Result<void> {
  return change(hub, (db) => (db.run(`DELETE FROM closings WHERE ${HERE} AND revision IS ?`, [...keyOf(closing), closing.revision ?? null]), { ok: true, value: undefined, events: "bookkeeping" }));
}

const HERE = "project = ? AND session = ? AND spec = ? AND phase = ?";
const keyOf = ({ project, session, phase }: Pick<Closing, "project" | "session" | "phase">) => [project, session, phase?.spec ?? "", phase?.phase ?? ""];
const drop = (db: Database, closing: Pick<Closing, "project" | "session" | "phase">) => void db.run(`DELETE FROM closings WHERE ${HERE}`, keyOf(closing));

// The session takes the phase again. Refused while its claim is being deleted. That and `beginGivingBack` are decided in
// one change each, so one of the two always sees the other. True: origin has to get a new claim for it.
export function keepPhase(hub: Hub, { project, session, ...phase }: { project: string; session: string; spec: string; phase: string }, now: number): Result<boolean> {
  return change<boolean>(hub, (db) => {
    if (waitingForDocuments(db, project, phase.spec)) return { ok: false, reason: "saved documents are still being published" };
    const going = db.query<{ host: string }, string[]>(`SELECT host FROM closings WHERE ${HERE}`).get(...keyOf({ project, session, phase }));
    if (going && holding(db, releaseOf({ project, ...phase }), now)) return { ok: false, reason: "you gave it back, and that is under way. Try again in a moment" };
    if (going) drop(db, { project, session, phase });
    keepUnsent(db, project, session, phase);
    const deleted = holding(db, deleteOf({ project, ...phase }), now)?.holder;
    // An older version that gives it back notes no delete.
    const held = claimsIn(db, project).find((row) => claimKey(row) === claimKey(phase) && row.session === session && row.sha !== undefined
      && (row.sha === deleted || (going && heldBy(row, { session, host: going.host }))));
    return held ? { ok: true, value: true, events: [renewClaim(db, held, now)] } : { ok: true, value: false, events: "bookkeeping" };
  });
}

export function currentClosing(db: Database, closing: Closing) {
  const { project, phase, session } = closing;
  if (phase && isClaimUnsent(db, project, phase)) return false;
  if (!db.query(`SELECT 1 FROM closings WHERE ${HERE} AND revision IS ?`).get(...keyOf(closing), closing.revision ?? null)) return false;
  if (phase ? waitingForDocuments(db, project, phase.spec, session) :
    db.query("SELECT 1 FROM document_saves WHERE project=? AND session=? AND landed IS NULL").get(project,session)) return false;
  return !closing.saves?.some(id => !db.query("SELECT 1 FROM document_saves WHERE id=? AND landed IS NOT NULL").get(id));
}

export function holdsDocuments(hub: Hub, project: string, spec: string) {
  const result = read(hub, db => waitingForDocuments(db, project, spec));
  return !result.ok || result.value;
}

export function reserveReturn(hub: Hub, claim: ClaimRow, now: number) {
  return change(hub, db => {
    if (waitingForDocuments(db, claim.project, claim.spec) || db.query(`SELECT 1 FROM closings WHERE ${HERE}`)
      .get(...keyOf({ ...claim, phase: claim }))) return { ok: false, reason: "waiting for saved work" };
    const lease = take(db, releaseOf(claim), claim.session, now, RELEASE_MS);
    return lease ? { ok: true, value: lease, events: "bookkeeping" } : { ok: false, reason: "claim return in progress" };
  });
}

export function beginGivingBack(hub: Hub, closing: Closing, claim: ClaimRow, by: string, now: number): Result<Lease | undefined> {
  return change(hub, (db) => {
    const isWanted = currentClosing(db, closing);
    return { ok: true, value: isWanted ? take(db, releaseOf(claim), by, now, RELEASE_MS) : undefined, events: "bookkeeping" };
  });
}
