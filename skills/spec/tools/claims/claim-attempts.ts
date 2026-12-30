import type { Database } from "bun:sqlite";
import { parseJson } from "../core/json";
import { processGone, processHolder } from "../core/pid-file";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import { read, type Hub } from "../hub/open";
import type { ReadClaim } from "./claim-store";
import { readPayload } from "./remote-payload";

// Claims whose push got no answer yet, by the commit they push. It is saved before the push, so a process that dies after it
// leaves something to go by.

export interface Attempt {
  claim: ReadClaim;
  // False: whoever tried was told that nothing was taken. A push can still arrive, and is undone then.
  wanted: boolean;
  // The process that tried judges it. After that the sender does.
  isLeft: boolean;
  madeAt: number;
}

// Nobody's process: its command is about to end.
const NOBODY = "nobody";
// No command takes as long. Its number can belong to another process by now.
const LONGEST_COMMAND_MS = 10 * 60_000;

export function saveAttempt(hub: Hub, project: string, { claim, sha, body }: ReadClaim, pid: number, now: number): Result<void> {
  return change(hub, (db) => {
    if (db.query("SELECT 1 FROM unsent_claims WHERE project = ? AND spec = ? AND phase = ?").get(project, claim.spec, claim.phase)) return { ok: false, reason: "a session on this computer has the phase" };
    // Tried twice within one second it can be the same commit, and then it is one attempt.
    db.run("INSERT OR REPLACE INTO claim_attempts (project, spec, phase, sha, session, body, wanted, sender, made_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)",
      [project, claim.spec, claim.phase, sha, claim.sessionId, body, processHolder(pid), now]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

// For the sender to look after. One that is still wanted becomes the claim when it is found.
export function leaveAttempt(hub: Hub, project: string, sha: string, isWanted: boolean): Result<void> {
  return change(hub, (db) => {
    db.run("UPDATE claim_attempts SET wanted = ?, sender = ? WHERE project = ? AND sha = ?", [isWanted ? 1 : 0, NOBODY, project, sha]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

export function forgetAttempt(hub: Hub, project: string, sha: string): Result<void> {
  return change(hub, (db) => {
    dropAttempt(db, project, sha);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
}

// False: somebody settled it already.
export const dropAttempt = (db: Database, project: string, sha: string): boolean =>
  db.run("DELETE FROM claim_attempts WHERE project = ? AND sha = ?", [project, sha]).changes > 0;

export const isAttempt = (db: Database, project: string, sha: string): boolean =>
  db.query("SELECT 1 FROM claim_attempts WHERE project = ? AND sha = ?").get(project, sha) !== null;

export function attemptsIn(db: Database, project: string, now: number): Attempt[] {
  return db.query<{ sha: string; body: string; wanted: 0 | 1; sender: string; madeAt: number }, [string]>(
    "SELECT sha, body, wanted, sender, made_at AS madeAt FROM claim_attempts WHERE project = ? ORDER BY made_at").all(project)
    .flatMap(({ sha, body, wanted, sender, madeAt }) => {
      const payload = readPayload(parseJson(body));
      return payload ? [{ claim: { ...payload, sha, body }, wanted: wanted === 1, isLeft: sender === NOBODY || processGone(sender) || now - madeAt > LONGEST_COMMAND_MS, madeAt }] : [];
    });
}

export const attemptsOf = (hub: Hub, project: string, now: number): Result<Attempt[]> => read(hub, (db) => attemptsIn(db, project, now));
