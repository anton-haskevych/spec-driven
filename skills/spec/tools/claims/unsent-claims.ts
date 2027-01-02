import type { Database } from "bun:sqlite";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { read, type Hub } from "../hub/open";
import { sameHost } from "../sessions/same-host";
import { attemptsIn } from "./claim-attempts";
import { claimOfRow, holderOfRow, type ClaimRow } from "./claim-row";
import { claimKey, claimsIn, takenEvent } from "./claim-store";
import { encodeRemotePayload, readPayload, type RemotePayload } from "./remote-payload";
import { identityOf, isSameClaim, type ClaimIdentity } from "./unsent-rules";

// Claims that were taken here and that origin doesn't have yet. sync/send-claims.ts brings them there.

// What its closing will say, once origin has the claim (sessions/closings.ts).
export interface GivenBack { commonDir: string; head?: string; saves?: string[]; askedAt: number }

export interface UnsentClaim extends RemotePayload {
  project: string;
  // Another one for each take. Whoever goes on with a row names it, because somebody can have taken the phase since.
  id: string;
  replaces: ClaimIdentity[];
  pushedAt?: number;
  givenBack?: GivenBack;
}

type Place = { spec: string; phase: string };
interface Stored { id: string; body: string; replaces: string; pushedAt: number | null; givenBack: string | null }

export function unsentClaimsIn(db: Database, project: string): UnsentClaim[] {
  return db.query<Stored, [string]>("SELECT id, body, replaces, pushed_at AS pushedAt, given_back AS givenBack FROM unsent_claims WHERE project = ? ORDER BY taken_at").all(project)
    .flatMap(({ id, body, replaces, pushedAt, givenBack }) => {
      const payload = readPayload(parseJson(body));
      return payload ? [{ ...payload, project, id, replaces: JSON.parse(replaces), ...(pushedAt !== null && { pushedAt }), ...(givenBack !== null && { givenBack: JSON.parse(givenBack) }) }] : [];
    });
}

export const unsentClaims = (hub: Hub, project: string): Result<UnsentClaim[]> => read(hub, (db) => unsentClaimsIn(db, project));

export const isClaimUnsent = (db: Database, project: string, at?: Place): boolean => at
  ? db.query("SELECT 1 FROM unsent_claims WHERE project = ? AND spec = ? AND phase = ?").get(project, at.spec, at.phase) !== null
  : db.query("SELECT 1 FROM unsent_claims WHERE project = ?").get(project) !== null;

export const unsentClaimIn = (db: Database, project: string, at: Place): UnsentClaim | undefined => unsentClaimsIn(db, project).find(({ claim }) => claimKey(claim) === claimKey(at));

const rowIdentity = ({ session, machine, takenAt }: ClaimRow): ClaimIdentity => ({ session, machine, takenAt });

// The hub decides for everybody on this computer. `had`: who has the phase, as whoever decided that it may be taken saw it.
// Answers with who has it when that is somebody else by now.
export function takeUnsent(hub: Hub, project: string, { claim, holder }: RemotePayload, had: ClaimRow | undefined, now: number): Result<ClaimRow | undefined> {
  return change<ClaimRow | undefined>(hub, (db) => {
    const has = claimsIn(db, project).find((row) => claimKey(row) === claimKey(claim));
    if (has && !(had && isSameClaim(rowIdentity(has), rowIdentity(had)))) return { ok: true, value: has, events: "bookkeeping" };
    if (attemptsIn(db, project, now).some((attempt) => attempt.wanted && claimKey(attempt.claim.claim) === claimKey(claim)))
      return { ok: false, reason: "somebody on this computer is just claiming it. Try again in a moment" };
    const before = unsentClaimIn(db, project, claim);
    // One that was never pushed is nowhere on origin. One that was can be there.
    const replaces = before ? [...before.replaces, ...(before.pushedAt === undefined ? [] : [identityOf(before)])] : has ? [rowIdentity(has)] : [];
    const payload = { claim: has ? { ...claim, takenFrom: has.session } : claim, holder };
    put(db, project, payload, replaces, before?.pushedAt);
    return { ok: true, value: undefined, events: [takenEvent(project, payload, has)] };
  });
}

function put(db: Database, project: string, { claim, holder }: RemotePayload, replaces: readonly ClaimIdentity[], pushedAt: number | undefined): void {
  db.run(`INSERT OR REPLACE INTO unsent_claims (project, spec, phase, id, session, person, machine, cwd, branch, taken_at, body, replaces, pushed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [project, claim.spec, claim.phase, crypto.randomUUID(), claim.sessionId, holder.user, holder.host, claim.workspace, claim.branch ?? null, claim.claimedAt, encodeRemotePayload(claim, holder), JSON.stringify(replaces), pushedAt ?? null]);
}

// False: the row is gone or somebody else's, so nothing may be pushed for it.
export function notePush(hub: Hub, { id }: UnsentClaim, at: number | undefined): Result<boolean> {
  return change(hub, (db) => ({ ok: true, value: db.run("UPDATE unsent_claims SET pushed_at = ? WHERE id = ?", [at ?? null, id]).changes > 0, events: "bookkeeping" }));
}

// False: somebody settled it, or took the phase since.
export const dropUnsent = (db: Database, { id }: UnsentClaim): boolean => db.run("DELETE FROM unsent_claims WHERE id = ?", [id]).changes > 0;

// True: it was never on its way, and nobody here had the phase before, so there is nothing to undo on origin. A claim of
// another computer that it was about to replace shows again. Every other one goes there first and comes back in order.
export function giveBackUnsent(db: Database, unsent: UnsentClaim, givenBack: GivenBack): boolean {
  if (unsent.pushedAt === undefined && unsent.replaces.every(({ machine }) => !sameHost(machine, unsent.holder.host))) return dropUnsent(db, unsent);
  db.run("UPDATE unsent_claims SET given_back = ? WHERE id = ?", [JSON.stringify(givenBack), unsent.id]);
  return false;
}

// Its session takes a phase again whose claim on origin may be about to go: a delete without an answer can still arrive, and it
// names that claim's commit. So origin gets a new one in its place, which the delete can't hit.
export function renewClaim(db: Database, held: ClaimRow, now: number): NewEvent {
  const payload = { claim: { ...claimOfRow(held), claimedAt: new Date(now).toISOString(), takenFrom: held.session }, holder: holderOfRow(held) };
  put(db, held.project, payload, [rowIdentity(held)], undefined);
  return takenEvent(held.project, payload, held);
}

// The same for one that a release was taking back. It can end before the delete arrives, and then the claim may stay.
export function renewUnsent(hub: Hub, unsent: UnsentClaim, now: number): Result<void> {
  const claim = { ...unsent.claim, claimedAt: new Date(now).toISOString() };
  return change(hub, (db) => {
    db.run("UPDATE unsent_claims SET taken_at = ?, body = ?, replaces = ?, pushed_at = NULL WHERE id = ?",
      [claim.claimedAt, encodeRemotePayload(claim, unsent.holder), JSON.stringify([...unsent.replaces, identityOf(unsent)]), unsent.id]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

// Its session takes the phase again.
export const keepUnsent = (db: Database, project: string, session: string, { spec, phase }: Place): void =>
  void db.run("UPDATE unsent_claims SET given_back = NULL WHERE project = ? AND spec = ? AND phase = ? AND session = ?", [project, spec, phase, session]);
