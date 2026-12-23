import type { Database } from "bun:sqlite";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { isHeld, LEASE_LOST, type Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import type { RemoteClaim } from "./remote";
import { claimRef } from "./remote-payload";
import type { RemoteClaimListing } from "./remote-read";

// A claim as the remote confirmed it. The claim files stay the authority until every command reads these rows.
export interface ConfirmedClaim {
  spec: string;
  phase: string;
  session: string;
  person: string;
  machine: string;
  sha: string;
}

interface Row extends ConfirmedClaim {
  cwd: string;
  branch: string | null;
  takenAt: string;
}

const COLUMNS = "spec, phase, session, person, machine, cwd, branch, taken_at AS takenAt, remote_sha AS sha";

export function confirmedClaims(hub: Hub, project: string): Result<Row[]> {
  return read(hub, (db) => rowsOf(db, project));
}

function rowsOf(db: Database, project: string): Row[] {
  return db.query<Row, [string]>(`SELECT ${COLUMNS} FROM claims WHERE project = ? ORDER BY spec, phase`).all(project);
}

// A claim and the text of its commit, which has everything the columns leave out.
export type ReadClaim = RemoteClaim & { body: string };

// The same listing the remote gives, so whoever shows claims decodes one kind.
export function claimListing(hub: Hub, project: string): Result<RemoteClaimListing> {
  const rows = read(hub, (db) => db.query<{ spec: string; phase: string; sha: string; body: string | null }, [string]>(
    "SELECT spec, phase, remote_sha AS sha, body FROM claims WHERE project = ? ORDER BY spec, phase").all(project));
  if (!rows.ok) return rows;
  if (rows.value.some(({ body }) => body === null)) return { ok: false, reason: "the claims have to be read again" };
  return { ok: true, value: { remote: "origin", listing: rows.value.map(({ spec, phase, sha, body }) => `${claimRef(spec, phase)}\0${sha}\0${body}\0`).join("") } };
}

// The commit of every claim ref the remote has, and what the ones the hub doesn't know say.
export interface RemoteClaims {
  shas: ReadonlyMap<string, string>;
  read: readonly ReadClaim[];
}

// Everything the remote had when `since` was the newest event. A claim that has claim news after it was taken or given
// back here in the meantime, so what was read about it is old.
export function storeClaims(hub: Hub, project: string, { shas, read: claims }: RemoteClaims, since: number, lease: Lease): Result<void> {
  return change(hub, (db) => {
    if (!isHeld(db, lease)) return { ok: false, reason: LEASE_LOST };
    const known = new Map(rowsOf(db, project).map((row) => [claimKey(row), row]));
    const events: NewEvent[] = [];
    for (const claim of claims) {
      const before = known.get(claimKey(claim.claim));
      if (before?.sha === claim.sha) keepBody(db, project, claim);
      if (before?.sha === claim.sha || changedSince(db, project, claim.claim, since)) continue;
      put(db, project, claim);
      events.push(taken(project, claim, before));
    }
    for (const [key, row] of known) {
      if (shas.has(key) || changedSince(db, project, row, since)) continue;
      drop(db, project, row, row.sha);
      events.push(released(project, row));
    }
    return { ok: true, value: undefined, events: events.length ? events : "bookkeeping" };
  });
}

// A command that pushed a claim. `since` is from before the push: the command may have slept after it.
export function storeTaken(hub: Hub, project: string, claim: ReadClaim, since: number): Result<void> {
  return change(hub, (db) => {
    if (changedSince(db, project, claim.claim, since)) return { ok: true, value: undefined, events: [] };
    const before = rowsOf(db, project).find((row) => claimKey(row) === claimKey(claim.claim));
    put(db, project, claim);
    return { ok: true, value: undefined, events: [taken(project, claim, before)] };
  });
}

// The event is written even when the hub never had the claim: it keeps a late round from adding it.
export function storeReleased(hub: Hub, project: string, target: { spec: string; phase: string }, sha: string, since: number): Result<void> {
  return change(hub, (db) => {
    if (changedSince(db, project, target, since)) return { ok: true, value: undefined, events: [] };
    const before = rowsOf(db, project).find((row) => claimKey(row) === claimKey(target) && row.sha === sha);
    drop(db, project, target, sha);
    return { ok: true, value: undefined, events: [released(project, before ?? target)] };
  });
}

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

function drop(db: Database, project: string, { spec, phase }: { spec: string; phase: string }, sha: string): void {
  db.run("DELETE FROM claims WHERE project = ? AND spec = ? AND phase = ? AND remote_sha = ?", [project, spec, phase, sha]);
}

function taken(project: string, { claim, holder }: RemoteClaim, before: Row | undefined): NewEvent {
  const from = before && before.person !== holder.user ? ` from ${before.person}` : "";
  return { project, kind: "claim-taken", spec: claim.spec, phase: claim.phase, person: holder.user, bySession: claim.sessionId,
    text: `${holder.user} took phase ${claim.phase} of ${claim.spec}${from} on ${holder.host}.` };
}

function released(project: string, { spec, phase, ...row }: { spec: string; phase: string; person?: string; session?: string }): NewEvent {
  return { project, kind: "claim-released", spec, phase, ...(row.person && { person: row.person }), ...(row.session && { bySession: row.session }),
    text: `Phase ${phase} of ${spec} is free.${row.person ? ` ${row.person} held it.` : ""}` };
}
