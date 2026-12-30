import { publishedRevision } from "./published-revision";
import type { Database } from "bun:sqlite";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { isHeld, LEASE_LOST, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { claimFromRecord } from "./claim";
import { dropAttempt, isAttempt } from "./claim-attempts";
import type { ClaimRow } from "./claim-row";
import { encodeRemotePayload, type RemoteClaim, type RemotePayload } from "./remote-payload";

// Who holds what, in every project of this computer. A row of `claims` is what origin confirmed. Without an origin it is the
// claim. `claims_now` adds what was taken here and is still on its way.

interface Stored { project: string; spec: string; phase: string; session: string; person: string; machine: string; cwd: string; branch: string | null; takenAt: string; sha: string; body: string | null }

const COLUMNS = "project, spec, phase, session, person, machine, cwd, branch, taken_at AS takenAt, remote_sha AS sha, body";

// Who has which phase, for everybody who doesn't mirror origin.
export const claimsIn = (db: Database, project?: string): ClaimRow[] => rowsOf(db, "claims_now", `${COLUMNS}, unsent`, project);

const confirmedClaimsIn = (db: Database, project: string): ClaimRow[] => rowsOf(db, "claims", `${COLUMNS}, 0 AS unsent`, project);

function rowsOf(db: Database, table: "claims" | "claims_now", columns: string, project?: string): ClaimRow[] {
  return db.query<Stored & { unsent: 0 | 1 }, [string | null]>(`SELECT ${columns} FROM ${table} WHERE ?1 IS NULL OR project = ?1 ORDER BY spec, phase`).all(project ?? null)
    .filter(row => !publishedRevision(row.session, row.cwd, { user: row.person, host: row.machine }))
    .map(({ branch, sha, body, unsent, ...row }) => {
      const { sessionName, takenFrom } = claimFromRecord(parseJson(body ?? "")) ?? {};
      return { ...row, ...(branch !== null && { branch }), ...(sha && { sha }), ...(unsent && { unsent: true as const }), ...(sessionName !== undefined && { sessionName }), ...(takenFrom !== undefined && { takenFrom }) };
    });
}

export const claimsOf = (hub: Hub, project: string): Result<ClaimRow[]> => read(hub, (db) => claimsIn(db, project));

// A claim and the text of its commit, which has everything the columns leave out.
export type ReadClaim = RemoteClaim & { body: string };

// The commit of every claim ref the remote has, and what the ones the hub doesn't know say.
export interface RemoteClaims {
  shas: ReadonlyMap<string, string>;
  read: readonly ReadClaim[];
}

// Everything the remote had when `since` was the newest event. A claim that has claim news after it was taken or given
// back here in the meantime, so what was read about it is old. One that somebody here is just taking is left to them: they
// still ask whether they may.
export function storeClaims(hub: Hub, project: string, { shas, read: claims }: RemoteClaims, since: number, lease: Lease): Result<void> {
  return change(hub, (db) => {
    if (!isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
    const known = new Map(confirmedClaimsIn(db, project).map((row) => [claimKey(row), row]));
    const events: NewEvent[] = [];
    for (const claim of claims) {
      const before = known.get(claimKey(claim.claim));
      if (before?.sha === claim.sha) keepBody(db, project, claim);
      if (before?.sha === claim.sha || changedSince(db, project, claim.claim, since) || isAttempt(db, project, claim.sha)) continue;
      put(db, project, claim);
      events.push(takenEvent(project, claim, before));
    }
    for (const [key, row] of known) {
      if (shas.has(key) || changedSince(db, project, row, since)) continue;
      drop(db, row);
      events.push(releasedEvent(row));
    }
    return { ok: true, value: undefined, events: events.length ? events : "bookkeeping" };
  });
}

// Whoever took a claim and may keep it. `since` is from before the push. False: there is newer news about it, so somebody
// else has it by now, or somebody settled this attempt already. `isFound`: it was the session's already, and only the row is
// missing here.
export function storeTaken(hub: Hub, project: string, claim: ReadClaim, since: number, isFound = false): Result<boolean> {
  return change(hub, (db) => {
    const before = confirmedClaimIn(db, project, claim.claim);
    if (before?.sha === claim.sha) return { ok: true, value: true, events: "bookkeeping" };
    const isMine = dropAttempt(db, project, claim.sha) || isFound;
    if (!isMine || changedSince(db, project, claim.claim, since)) return { ok: true, value: false, events: "bookkeeping" };
    put(db, project, claim);
    return { ok: true, value: true, events: [takenEvent(project, claim, before)] };
  });
}

// The same in a change that settles more than the claim. Undefined: there is newer news about the phase, so what origin had is old.
export function putConfirmed(db: Database, project: string, claim: ReadClaim, since: number): NewEvent | undefined {
  if (changedSince(db, project, claim.claim, since)) return undefined;
  const before = confirmedClaimIn(db, project, claim.claim);
  put(db, project, claim);
  return takenEvent(project, claim, before);
}

export function dropConfirmed(db: Database, project: string, at: { spec: string; phase: string }): void {
  const row = confirmedClaimIn(db, project, at);
  if (row) drop(db, row);
}

const confirmedClaimIn = (db: Database, project: string, at: { spec: string; phase: string }) => confirmedClaimsIn(db, project).find((row) => claimKey(row) === claimKey(at));

export const confirmedClaim = (hub: Hub, project: string, at: { spec: string; phase: string }): Result<ClaimRow | undefined> => read(hub, (db) => confirmedClaimIn(db, project, at));

// Without an origin the row alone decides. Answers with who has it.
export function takeHere(hub: Hub, project: string, claim: ReadClaim, mayReplace: (row: ClaimRow) => boolean): Result<{ had?: ClaimRow; held: boolean }> {
  return change<{ had?: ClaimRow; held: boolean }>(hub, (db) => {
    const had = claimsIn(db, project).find((row) => claimKey(row) === claimKey(claim.claim)), known = had && { had };
    if (had && !mayReplace(had)) return { ok: true, value: { ...known, held: true }, events: "bookkeeping" };
    put(db, project, claim);
    return { ok: true, value: { ...known, held: false }, events: [takenEvent(project, claim, had)] };
  });
}

// A claim an older version kept without an origin. Whoever took the phase since keeps it.
export function putIfFree(db: Database, project: string, claim: RemotePayload): void {
  if (claimsIn(db, project).some((row) => claimKey(row) === claimKey(claim.claim))) return;
  put(db, project, { ...claim, sha: "", body: encodeRemotePayload(claim.claim, claim.holder) });
}

// `since` is from before its ref was deleted. The event is written even when the hub doesn't have the claim: it keeps a late
// round from adding it.
export function storeReleased(hub: Hub, claim: ClaimRow, since: number): Result<void> {
  return change(hub, (db) => {
    if (changedSince(db, claim.project, claim, since)) return { ok: true, value: undefined, events: "bookkeeping" };
    drop(db, claim);
    return { ok: true, value: undefined, events: [releasedEvent(claim)] };
  });
}

// What a session gave back, also when the command that did it died before it could say so.
export const releasedBy = (hub: Hub, project: string, session: string, host: string): Result<{ spec: string; phase: string }[]> => read(hub, (db) => db.query<{ spec: string; phase: string }, [string, string, string]>(
  "SELECT spec, phase FROM events WHERE project = ? AND by_session = ? AND machine = ? COLLATE NOCASE AND kind = 'claim-released' AND spec IS NOT NULL AND phase IS NOT NULL GROUP BY spec, phase ORDER BY max(seq)").all(project, session, host));

export const claimKey = ({ spec, phase }: { spec: string; phase: string }) => `${spec}#${phase}`;

function changedSince(db: Database, project: string, { spec, phase }: { spec: string; phase: string }, since: number): boolean {
  return db.query(`SELECT 1 FROM events WHERE seq > ? AND project = ? AND spec = ? AND phase = ? AND kind IN ('claim-taken', 'claim-released')`)
    .get(since, project, spec, phase) !== null;
}

function keepBody(db: Database, project: string, { sha, body }: ReadClaim): void {
  db.run("UPDATE claims SET body = ? WHERE project = ? AND remote_sha = ? AND body IS NULL", [body, project, sha]);
}

function put(db: Database, project: string, { claim, holder, sha, body }: ReadClaim): void {
  db.run(`INSERT OR REPLACE INTO claims (project, spec, phase, session, person, machine, cwd, branch, taken_at, remote_sha, body)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [project, claim.spec, claim.phase, claim.sessionId, holder.user, holder.host, claim.workspace, claim.branch ?? null, claim.claimedAt, sha, body]);
}

function drop(db: Database, { project, spec, phase, sha }: ClaimRow): void {
  db.run("DELETE FROM claims WHERE project = ? AND spec = ? AND phase = ? AND remote_sha = ?", [project, spec, phase, sha ?? ""]);
}

export function takenEvent(project: string, { claim, holder }: RemotePayload, before: ClaimRow | undefined): NewEvent {
  const from = before && before.person !== holder.user ? ` from ${before.person}` : "";
  return { project, kind: "claim-taken", spec: claim.spec, phase: claim.phase, person: holder.user, machine: holder.host, bySession: claim.sessionId,
    text: `${holder.user} took phase ${claim.phase} of ${claim.spec}${from} on ${holder.host}.` };
}

export function releasedEvent({ project, spec, phase, person, session, machine }: ClaimRow): NewEvent {
  return { project, kind: "claim-released", spec, phase, machine, ...(person && { person }), ...(session && { bySession: session }),
    text: `Phase ${phase} of ${spec} is free.${person ? ` ${person} held it.` : ""}` };
}
